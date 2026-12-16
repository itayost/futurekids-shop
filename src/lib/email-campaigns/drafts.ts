import { sql } from '@/lib/db';
import type { Audience, CampaignStatus, EmailCampaign, EmailContent, EmailListRow } from './types';

export interface SavedEmailDraft {
  id: number;
  revision: number;
}

type Row = Record<string, unknown>;

const iso = (v: unknown): string => new Date(v as string | Date).toISOString();
const isoOrNull = (v: unknown): string | null => (v == null ? null : iso(v));

function trimmed(content: EmailContent) {
  return {
    name: content.name.trim(),
    subject: content.subject.trim(),
    preheader: content.preheader.trim(),
    headline: content.headline.trim(),
    body: content.body.trim(),
    buttonLabel: content.buttonLabel.trim(),
    buttonUrl: content.buttonUrl.trim(),
    imageUrl: content.imageUrl?.trim() || null,
  };
}

/**
 * Keeps what the owner wrote so far, finished or not. Without an id it is a new
 * draft. With one it is written over, only while it is still a draft and the
 * screen that saves has seen its newest text. null says it is not. A screen whose
 * last answer was lost on the way may save again: what is stored is its own.
 */
export async function saveEmailDraft(input: {
  id: number | null;
  /** The revision the screen opened with, or got from its last save. */
  revision: number | null;
  /** The screen that saves. */
  editor: string;
  content: EmailContent;
}): Promise<SavedEmailDraft | null> {
  const { id, revision, editor } = input;
  const c = trimmed(input.content);

  // The screen's name is the draft's key, so a first save that comes twice is one draft.
  const rows =
    id === null
      ? await sql`
          INSERT INTO email_campaigns AS e
            (draft_key, name, subject, preheader, headline, body, button_label, button_url, image_url,
             status, editor)
          VALUES (${editor}, ${c.name}, ${c.subject}, ${c.preheader}, ${c.headline}, ${c.body},
                  ${c.buttonLabel}, ${c.buttonUrl}, ${c.imageUrl}, 'draft', ${editor})
          ON CONFLICT (draft_key) DO UPDATE
          SET name = EXCLUDED.name, subject = EXCLUDED.subject, preheader = EXCLUDED.preheader,
              headline = EXCLUDED.headline, body = EXCLUDED.body, button_label = EXCLUDED.button_label,
              button_url = EXCLUDED.button_url, image_url = EXCLUDED.image_url,
              revision = e.revision + 1, updated_at = now()
          WHERE e.status = 'draft' AND e.editor = ${editor}
          RETURNING e.id, e.revision`
      : await sql`
          UPDATE email_campaigns
          SET name = ${c.name}, subject = ${c.subject}, preheader = ${c.preheader}, headline = ${c.headline},
              body = ${c.body}, button_label = ${c.buttonLabel}, button_url = ${c.buttonUrl},
              image_url = ${c.imageUrl}, revision = revision + 1, editor = ${editor}, updated_at = now()
          WHERE id = ${id} AND status = 'draft' AND (revision = ${revision}::int OR editor = ${editor})
          RETURNING id, revision`;
  return rows.length > 0 ? { id: Number(rows[0].id), revision: Number(rows[0].revision) } : null;
}

/** The content columns of an email_campaigns row. */
export function contentOf(r: Row): EmailContent {
  return {
    name: r.name as string,
    subject: r.subject as string,
    preheader: r.preheader as string,
    headline: r.headline as string,
    body: r.body as string,
    buttonLabel: r.button_label as string,
    buttonUrl: r.button_url as string,
    imageUrl: (r.image_url as string | null) ?? null,
  };
}

function toCampaign(r: Row): EmailCampaign {
  return {
    id: Number(r.id),
    content: contentOf(r),
    status: r.status as CampaignStatus,
    audience: (r.audience as Audience | null) ?? null,
    dryRun: r.dry_run as boolean,
    note: r.note as string,
    revision: Number(r.revision),
    testedRevision: r.tested_revision == null ? null : Number(r.tested_revision),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    startedAt: isoOrNull(r.started_at),
    finishedAt: isoOrNull(r.finished_at),
  };
}

export async function loadEmail(id: number): Promise<EmailCampaign | null> {
  const rows = await sql`SELECT * FROM email_campaigns WHERE id = ${id}`;
  return rows.length > 0 ? toCampaign(rows[0]) : null;
}

/** Open campaigns first, then drafts by last change, then sent ones by finish. */
export async function listEmails(): Promise<EmailListRow[]> {
  const rows = await sql`
    WITH counts AS (
      SELECT campaign_id,
             COUNT(*) AS total,
             COUNT(*) FILTER (WHERE status NOT IN ('queued', 'sending')) AS handled,
             COUNT(*) FILTER (WHERE status IN ('sent', 'dry_run')) AS sent,
             COUNT(*) FILTER (WHERE bounced_at IS NOT NULL) AS bounced,
             COUNT(*) FILTER (WHERE clicked_at IS NOT NULL) AS clicked
      FROM email_campaign_recipients
      GROUP BY campaign_id
    )
    SELECT e.id, e.name, e.subject, e.image_url, e.status, e.note, e.dry_run,
           e.updated_at, e.started_at, e.finished_at,
           COALESCE(c.total, 0) AS total, COALESCE(c.handled, 0) AS handled,
           COALESCE(c.sent, 0) AS sent, COALESCE(c.bounced, 0) AS bounced, COALESCE(c.clicked, 0) AS clicked
    FROM email_campaigns e
    LEFT JOIN counts c ON c.campaign_id = e.id
    ORDER BY CASE e.status WHEN 'sending' THEN 0 WHEN 'paused' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
             CASE WHEN e.status = 'draft' THEN e.updated_at END DESC,
             CASE WHEN e.status = 'done' THEN e.finished_at END DESC,
             e.id DESC`;
  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name as string,
    subject: r.subject as string,
    imageUrl: (r.image_url as string | null) ?? null,
    status: r.status as CampaignStatus,
    note: r.note as string,
    dryRun: r.dry_run as boolean,
    updatedAt: iso(r.updated_at),
    startedAt: isoOrNull(r.started_at),
    finishedAt: isoOrNull(r.finished_at),
    total: Number(r.total),
    handled: Number(r.handled),
    sent: Number(r.sent),
    bounced: Number(r.bounced),
    clicked: Number(r.clicked),
  }));
}

/** Removes a draft. False when it was sent or started, or is gone. */
export async function deleteDraft(id: number): Promise<boolean> {
  const rows = await sql`DELETE FROM email_campaigns WHERE id = ${id} AND status = 'draft' RETURNING id`;
  return rows.length > 0;
}

/**
 * A new untested draft with the content of an existing email. A double click
 * on the same screen gives the same copy. null when the source is gone.
 */
export async function copyEmail(id: number, editor: string): Promise<number | null> {
  const rows = await sql`
    INSERT INTO email_campaigns AS e
      (draft_key, name, subject, preheader, headline, body, button_label, button_url, image_url, status, editor)
    SELECT ${`copy_${id}_${editor}`}, name, subject, preheader, headline, body, button_label, button_url,
           image_url, 'draft', ${editor}
    FROM email_campaigns WHERE id = ${id}
    ON CONFLICT (draft_key) DO UPDATE SET draft_key = e.draft_key
    RETURNING e.id`;
  return rows.length > 0 ? Number(rows[0].id) : null;
}

/** Records that a test send went out with this revision. False when the draft moved on. */
export async function markTested(id: number, revision: number): Promise<boolean> {
  const rows = await sql`
    UPDATE email_campaigns SET tested_revision = ${revision}::int
    WHERE id = ${id} AND status = 'draft' AND revision = ${revision}::int
    RETURNING id`;
  return rows.length > 0;
}
