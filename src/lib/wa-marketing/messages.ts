import { sql } from '@/lib/db';
import { MISSING_NOTE, NOT_SENT_NOTE } from './message-notes';
import { hasUnknownOutcome, type MarketingMessage, type MessageStatus } from './types';
import { TEMPLATE_LANGUAGE, type MetaTemplate } from '@/lib/whatsapp/template-api';

/** After this long Meta lists every message it has, so one it does not list never got there. */
const SETTLE_MINUTES = 15;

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
  fixes_id: string | number | null;
  revision: number;
  created_at: string | Date;
  updated_at: string | Date;
}

function toMessage(row: MessageRow): MarketingMessage {
  return {
    id: Number(row.id),
    name: row.name,
    title: row.title,
    body: row.body,
    imageUrl: row.image_url,
    button: row.button_label || row.button_url ? { label: row.button_label ?? '', url: row.button_url ?? '' } : null,
    status: row.status,
    statusNote: row.status_note,
    fixesId: row.fixes_id === null ? null : Number(row.fixes_id),
    revision: Number(row.revision),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listMessages(): Promise<MarketingMessage[]> {
  const rows = (await sql`
    SELECT id, name, title, body, image_url, button_label, button_url, status, status_note, fixes_id,
           revision, created_at, updated_at
    FROM wa_templates
    ORDER BY created_at DESC, id DESC
  `) as MessageRow[];
  return rows.map(toMessage);
}

interface StatusRow {
  id: string | number;
  name: string;
  status: MessageStatus;
  status_note: string;
  /** Nothing happened to it for SETTLE_MINUTES. */
  settled: boolean;
}

/**
 * What a message Meta does not list turns into; null when nothing changes. One
 * that was just sent may only be missing from the list for a moment.
 */
function notListed(row: StatusRow): StatusAndNote | null {
  if (!row.settled) return null;
  if (row.status !== 'draft') return { status: 'unavailable', note: MISSING_NOTE };
  const isLost = hasUnknownOutcome({ status: row.status, statusNote: row.status_note });
  return isLost ? { status: 'draft', note: NOT_SENT_NOTE } : null;
}

/** Only while the message is as it was read: it may have moved on while Meta was asked. */
async function updateStatus(row: StatusRow, next: StatusAndNote): Promise<void> {
  await sql`
    UPDATE wa_templates SET status = ${next.status}, status_note = ${next.note}, updated_at = now()
    WHERE id = ${row.id} AND name = ${row.name} AND status = ${row.status} AND status_note = ${row.status_note}`;
}

/**
 * Brings stored statuses in line with Meta, matching Hebrew templates by name.
 * Templates written elsewhere are never imported. A draft Meta already lists
 * is one whose creation timed out. A sent message Meta no longer lists is
 * unavailable; a draft Meta does not list stays a draft, and one nobody knew
 * about for a while turns out not to have arrived.
 */
export async function syncMessages(api: { list: () => Promise<MetaTemplate[]> }): Promise<void> {
  // Our rows come first: a message created while Meta is being asked is not in
  // Meta's answer yet and must not be read as missing.
  const rows = (await sql`
    SELECT id, name, status, status_note, updated_at < now() - make_interval(mins => ${SETTLE_MINUTES}::int) AS settled
    FROM wa_templates`) as StatusRow[];
  const listed = await api.list();
  const byName = new Map(listed.filter((t) => t.language === TEMPLATE_LANGUAGE).map((t) => [t.name, t]));

  for (const row of rows) {
    const meta = byName.get(row.name);
    const next = meta ? fromMetaStatus(meta.status, meta.rejectedReason) : notListed(row);

    if (next && (next.status !== row.status || next.note !== row.status_note)) {
      await updateStatus(row, next);
    }
  }
}
