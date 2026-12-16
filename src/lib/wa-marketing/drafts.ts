import { sql } from '@/lib/db';
import { usesName, type MessageDraft } from './compose';
import { UNKNOWN_OUTCOME_NOTE } from './message-notes';
import type { MessageStatus } from './types';

export interface SavedDraft {
  id: number;
  revision: number;
}

/**
 * Keeps what the owner wrote so far, finished or not. Without an id it is a new
 * draft. With one it is written over, only while it is still a draft that Meta
 * cannot have, and the screen that saves has seen its newest text. null says it
 * is not. A screen whose last answer was lost on the way may save again: what is
 * stored is its own.
 */
export async function saveDraft(input: {
  id: number | null;
  /** The revision the screen opened with, or got from its last save. */
  revision: number | null;
  /** The screen that saves. */
  editor: string;
  draft: MessageDraft;
  imageUrl: string | null;
  /** The message this one is meant to replace. */
  fixesId: number | null;
}): Promise<SavedDraft | null> {
  const { id, revision, editor, imageUrl, fixesId } = input;
  const title = input.draft.title.trim();
  const body = input.draft.body.trim();
  const label = input.draft.buttonLabel.trim() || null;
  const url = input.draft.buttonUrl.trim() || null;

  // Meta learns a message's name when it is sent. Until then it is the name of the
  // screen, so a first save that comes twice is still one draft.
  const rows =
    id === null
      ? await sql`
          INSERT INTO wa_templates AS t
            (name, title, body, uses_name, image_url, button_label, button_url, status, editor, fixes_id)
          VALUES (${`draft_${editor}`}, ${title}, ${body}, ${usesName(body)}, ${imageUrl}, ${label}, ${url},
                  'draft', ${editor}, (SELECT id FROM wa_templates WHERE id = ${fixesId}::bigint))
          ON CONFLICT (name) DO UPDATE
          SET title = EXCLUDED.title, body = EXCLUDED.body, uses_name = EXCLUDED.uses_name,
              image_url = EXCLUDED.image_url, button_label = EXCLUDED.button_label, button_url = EXCLUDED.button_url,
              status_note = '', revision = t.revision + 1, updated_at = now()
          WHERE t.status = 'draft' AND t.status_note <> ${UNKNOWN_OUTCOME_NOTE} AND t.editor = ${editor}
          RETURNING t.id, t.revision`
      : await sql`
          UPDATE wa_templates
          SET title = ${title}, body = ${body}, uses_name = ${usesName(body)}, image_url = ${imageUrl},
              button_label = ${label}, button_url = ${url}, status_note = '',
              revision = revision + 1, editor = ${editor}, updated_at = now()
          WHERE id = ${id} AND status = 'draft' AND status_note <> ${UNKNOWN_OUTCOME_NOTE}
            AND (revision = ${revision}::int OR editor = ${editor})
          RETURNING id, revision`;
  return rows.length > 0 ? { id: Number(rows[0].id), revision: Number(rows[0].revision) } : null;
}

/** The address of a message's stored picture. */
export async function storedImageOf(id: number): Promise<string | null> {
  const rows = await sql`SELECT image_url FROM wa_templates WHERE id = ${id}`;
  return (rows[0]?.image_url as string | null | undefined) ?? null;
}

/**
 * Takes a draft for one run that is about to create it at Meta under `name`. The
 * row says "nobody knows" from here on, so a run that dies leaves the truth, and
 * a second run gets false. So does a run that read a text which changed since:
 * Meta and the shop must hold the same one.
 */
export async function claimDraft(id: number, name: string, revision: number): Promise<boolean> {
  const rows = await sql`
    UPDATE wa_templates SET name = ${name}, status_note = ${UNKNOWN_OUTCOME_NOTE}, updated_at = now()
    WHERE id = ${id} AND revision = ${revision}::int AND status = 'draft' AND status_note <> ${UNKNOWN_OUTCOME_NOTE}
    RETURNING id`;
  return rows.length > 0;
}

/** The ending of the run that claimed the draft. A status that came from Meta meanwhile stays. */
export async function settleDraft(id: number, name: string, status: MessageStatus, note: string): Promise<void> {
  await sql`
    UPDATE wa_templates SET status = ${status}, status_note = ${note}, updated_at = now()
    WHERE id = ${id} AND name = ${name} AND status = 'draft'`;
}

/** Why a run ended before it claimed the draft. */
export async function noteOnDraft(id: number, note: string): Promise<void> {
  await sql`
    UPDATE wa_templates SET status_note = ${note}, updated_at = now()
    WHERE id = ${id} AND status = 'draft' AND status_note <> ${UNKNOWN_OUTCOME_NOTE}`;
}

/**
 * Removes a message that never went out to customers, with its practice sends.
 * False when it did go out, when a send is open, when Meta may have it and nobody
 * knows yet, or when it is gone. A practice send is open only while the server
 * practises (`dryRun`): afterwards nothing would ever finish it.
 */
export async function removeMessage(id: number, dryRun: boolean): Promise<boolean> {
  const rows = await sql`
    WITH target AS (
      SELECT t.id FROM wa_templates t
      WHERE t.id = ${id} AND NOT (t.status = 'draft' AND t.status_note = ${UNKNOWN_OUTCOME_NOTE})
        AND NOT EXISTS (
          SELECT 1 FROM campaigns c
          WHERE c.template_id = t.id AND (NOT c.dry_run OR (${dryRun}::boolean AND c.status <> 'done')))
    ),
    practice AS (
      DELETE FROM campaigns WHERE template_id IN (SELECT id FROM target)
    )
    DELETE FROM wa_templates WHERE id IN (SELECT id FROM target)
    RETURNING id`;
  return rows.length > 0;
}
