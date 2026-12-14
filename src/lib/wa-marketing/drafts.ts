import { sql } from '@/lib/db';
import { metaTemplateName, usesName, type MessageDraft } from './compose';
import { UNKNOWN_OUTCOME_NOTE } from './message-notes';
import type { MessageStatus } from './types';

/**
 * Keeps what the owner wrote so far, finished or not. Without an id it is a new
 * draft. With one it is written over, only while it is still a draft that Meta
 * cannot have; null says it no longer is. Returns the id.
 */
export async function saveDraft(input: {
  id: number | null;
  draft: MessageDraft;
  imageUrl: string | null;
  /** The message this one is meant to replace. */
  fixesId: number | null;
}): Promise<number | null> {
  const { id, imageUrl, fixesId } = input;
  const title = input.draft.title.trim();
  const body = input.draft.body.trim();
  const label = input.draft.buttonLabel.trim() || null;
  const url = input.draft.buttonUrl.trim() || null;

  // Meta learns a message's name when it is sent; until then any free name will do.
  const rows =
    id === null
      ? await sql`
          INSERT INTO wa_templates (name, title, body, uses_name, image_url, button_label, button_url, status, fixes_id)
          VALUES (${metaTemplateName(new Date())}, ${title}, ${body}, ${usesName(body)}, ${imageUrl}, ${label}, ${url},
                  'draft', (SELECT id FROM wa_templates WHERE id = ${fixesId}::bigint))
          RETURNING id`
      : await sql`
          UPDATE wa_templates
          SET title = ${title}, body = ${body}, uses_name = ${usesName(body)}, image_url = ${imageUrl},
              button_label = ${label}, button_url = ${url}, status_note = '', updated_at = now()
          WHERE id = ${id} AND status = 'draft' AND status_note <> ${UNKNOWN_OUTCOME_NOTE}
          RETURNING id`;
  return rows.length > 0 ? Number(rows[0].id) : null;
}

/** The address of a message's stored picture. */
export async function storedImageOf(id: number): Promise<string | null> {
  const rows = await sql`SELECT image_url FROM wa_templates WHERE id = ${id}`;
  return (rows[0]?.image_url as string | null | undefined) ?? null;
}

/**
 * Takes a draft for one run that is about to create it at Meta under `name`. The
 * row says "nobody knows" from here on, so a run that dies leaves the truth, and
 * a second run gets false.
 */
export async function claimDraft(id: number, name: string): Promise<boolean> {
  const rows = await sql`
    UPDATE wa_templates SET name = ${name}, status_note = ${UNKNOWN_OUTCOME_NOTE}, updated_at = now()
    WHERE id = ${id} AND status = 'draft' AND status_note <> ${UNKNOWN_OUTCOME_NOTE}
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
 * Removes a message that never went out to customers, with its finished practice
 * sends. False when it did go out, when a send is open, or when it is gone.
 */
export async function removeMessage(id: number): Promise<boolean> {
  const rows = await sql`
    WITH target AS (
      SELECT t.id FROM wa_templates t
      WHERE t.id = ${id} AND NOT EXISTS (
        SELECT 1 FROM campaigns c WHERE c.template_id = t.id AND (NOT c.dry_run OR c.status <> 'done'))
    ),
    practice AS (
      DELETE FROM campaigns WHERE template_id IN (SELECT id FROM target)
    )
    DELETE FROM wa_templates WHERE id IN (SELECT id FROM target)
    RETURNING id`;
  return rows.length > 0;
}
