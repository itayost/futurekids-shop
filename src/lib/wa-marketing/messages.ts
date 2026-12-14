import { sql } from '@/lib/db';
import type { MessageDraft } from './compose';
import { usesName } from './compose';
import type { MarketingMessage, MessageStatus } from './types';
import { TEMPLATE_LANGUAGE, type MetaTemplate } from '@/lib/whatsapp/template-api';

/** The creation call was made and nobody knows if Meta got it. Such a draft is never deleted. */
export const UNKNOWN_OUTCOME_NOTE = 'לא ברור אם ההודעה הגיעה ל-Meta. רעננו את הדף בעוד כמה דקות.';
/** The creation call was never made, or no token was available. */
export const NOT_SENT_NOTE = 'ההודעה לא נשלחה ל-Meta. נסו שוב בעוד כמה דקות.';
const MISSING_NOTE = 'Meta כבר לא מציגה את ההודעה.';

interface StatusAndNote {
  status: MessageStatus;
  note: string;
}

/** Meta's word for a template's state, as ours. Anything new or odd is "unavailable" with Meta's word. */
export function fromMetaStatus(status: string, rejectedReason: string | null = null): StatusAndNote {
  switch (status) {
    case 'APPROVED':
      return { status: 'approved', note: '' };
    case 'PENDING':
    case 'IN_APPEAL':
      return { status: 'pending', note: '' };
    case 'REJECTED':
      return { status: 'rejected', note: rejectedReason ?? '' };
    default:
      return { status: 'unavailable', note: status };
  }
}

interface MessageRow {
  id: string | number;
  name: string;
  title: string;
  body: string;
  image_url: string | null;
  button_label: string | null;
  button_url: string | null;
  status: MessageStatus;
  status_note: string;
  created_at: string | Date;
}

function toMessage(row: MessageRow): MarketingMessage {
  return {
    id: Number(row.id),
    name: row.name,
    title: row.title,
    body: row.body,
    imageUrl: row.image_url,
    button: row.button_label && row.button_url ? { label: row.button_label, url: row.button_url } : null,
    status: row.status,
    statusNote: row.status_note,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function listMessages(): Promise<MarketingMessage[]> {
  const rows = (await sql`
    SELECT id, name, title, body, image_url, button_label, button_url, status, status_note, created_at
    FROM wa_templates
    ORDER BY created_at DESC, id DESC
  `) as MessageRow[];
  return rows.map(toMessage);
}

export async function insertDraft(input: {
  name: string;
  draft: MessageDraft;
  imageUrl: string | null;
}): Promise<number> {
  const { draft } = input;
  const label = draft.buttonLabel.trim();
  const url = draft.buttonUrl.trim();
  const hasButton = label !== '' && url !== '';

  const rows = (await sql`
    INSERT INTO wa_templates (name, title, body, uses_name, image_url, button_label, button_url, status)
    VALUES (${input.name}, ${draft.title.trim()}, ${draft.body.trim()}, ${usesName(draft.body)},
            ${input.imageUrl}, ${hasButton ? label : null}, ${hasButton ? url : null}, 'draft')
    RETURNING id
  `) as Array<{ id: string | number }>;
  return Number(rows[0].id);
}

export async function setMessageStatus(id: number, status: MessageStatus, note: string): Promise<void> {
  await sql`UPDATE wa_templates SET status = ${status}, status_note = ${note}, updated_at = now() WHERE id = ${id}`;
}

/**
 * Only a draft can be removed: once a message has reached Meta it stays. A
 * draft that may have reached Meta (its creation outcome is unknown) stays too.
 */
export async function deleteDraft(id: number): Promise<void> {
  await sql`DELETE FROM wa_templates WHERE id = ${id} AND status = 'draft' AND status_note <> ${UNKNOWN_OUTCOME_NOTE}`;
}

/**
 * Brings stored statuses in line with Meta, matching Hebrew templates by name.
 * Templates written elsewhere are never imported. A draft Meta already lists
 * is one whose creation timed out. A sent message Meta no longer lists is
 * unavailable; a draft Meta does not list stays a draft.
 */
export async function syncMessages(api: { list: () => Promise<MetaTemplate[]> }): Promise<void> {
  // Our rows come first: a message created while Meta is being asked is not in
  // Meta's answer yet and must not be read as missing.
  const rows = (await sql`SELECT id, name, status, status_note FROM wa_templates`) as Array<{
    id: string | number;
    name: string;
    status: MessageStatus;
    status_note: string;
  }>;
  const listed = await api.list();
  const byName = new Map(listed.filter((t) => t.language === TEMPLATE_LANGUAGE).map((t) => [t.name, t]));

  for (const row of rows) {
    const meta = byName.get(row.name);
    let next: StatusAndNote | null;
    if (meta) next = fromMetaStatus(meta.status, meta.rejectedReason);
    else next = row.status === 'draft' ? null : { status: 'unavailable', note: MISSING_NOTE };

    if (next && (next.status !== row.status || next.note !== row.status_note)) {
      await setMessageStatus(Number(row.id), next.status, next.note);
    }
  }
}
