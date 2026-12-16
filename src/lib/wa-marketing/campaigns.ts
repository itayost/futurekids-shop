import { sql } from '@/lib/db';
import type { CampaignRow, CampaignStatus } from './types';

/** A person and the claim a result belongs to: `attempts` is the value claimNext returned. */
export interface Recipient {
  campaignId: number;
  phone: string;
  attempts: number;
}

export interface ClaimedRecipient extends Recipient {
  firstName: string;
  templateName: string;
  usesName: boolean;
  imageUrl: string | null;
  attempts: number;
}

/** Claims allowed per person before the person is marked failed. */
export const MAX_ATTEMPTS = 3;

const STUCK_NOTE = 'לא התקבל מענה מ-Meta. התוצאה לא ידועה.';

/**
 * Who a campaign of this message reaches: everyone on the list who has not opted
 * out and is not already queued, sending, sent or unknown in a real campaign of
 * the same message. Written once: the count the admin confirms and the people
 * who get queued come from the same fragment.
 */
function audience(messageId: number) {
  return sql`
    SELECT s.phone, s.first_name FROM wa_subscribers s
    WHERE NOT EXISTS (SELECT 1 FROM wa_opt_outs o WHERE o.phone = s.phone)
      AND NOT EXISTS (
        SELECT 1 FROM campaign_recipients r JOIN campaigns c ON c.id = r.campaign_id
        WHERE r.phone = s.phone AND c.template_id = ${messageId} AND NOT c.dry_run
          AND r.status IN ('queued','sending','sent','unknown'))`;
}

export async function countAudience(messageId: number): Promise<number> {
  const rows = await sql`SELECT count(*) AS n FROM (${audience(messageId)}) a`;
  return Number(rows[0].n);
}

/**
 * One statement: the campaign and its people are created together, only when the
 * message is approved, the count is the one the admin saw and is above zero, and
 * no campaign of this message and mode is open. Returns null otherwise.
 */
export async function createCampaign(input: {
  messageId: number;
  confirmedCount: number;
  dryRun: boolean;
}): Promise<number | null> {
  const { messageId, confirmedCount, dryRun } = input;
  const rows = await sql`
    WITH audience AS (${audience(messageId)}),
    created AS (
      INSERT INTO campaigns (template_id, status, dry_run)
      SELECT t.id, 'sending', ${dryRun}::boolean FROM wa_templates t
      WHERE t.id = ${messageId} AND t.status = 'approved'
        AND (SELECT count(*) FROM audience) = ${confirmedCount}::int AND ${confirmedCount}::int > 0
      ON CONFLICT DO NOTHING RETURNING id
    )
    INSERT INTO campaign_recipients (campaign_id, phone, first_name)
    SELECT created.id, audience.phone, audience.first_name FROM created CROSS JOIN audience
    RETURNING campaign_id`;
  return rows.length > 0 ? Number(rows[0].campaign_id) : null;
}

/** True while a campaign of this message in this mode is sending or paused. */
export async function hasOpenCampaign(messageId: number, dryRun: boolean): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM campaigns WHERE template_id = ${messageId} AND dry_run = ${dryRun} AND status <> 'done' LIMIT 1`;
  return rows.length > 0;
}

/** Hands out one queued person, never an opted-out one, and counts the attempt. */
export async function claimNext(dryRun: boolean): Promise<ClaimedRecipient | null> {
  const rows = await sql`
    WITH n AS MATERIALIZED (
      SELECT q.campaign_id, q.phone FROM campaign_recipients q JOIN campaigns c ON c.id = q.campaign_id
      WHERE q.status = 'queued' AND c.status = 'sending' AND c.dry_run = ${dryRun}
        AND NOT EXISTS (SELECT 1 FROM wa_opt_outs o WHERE o.phone = q.phone)
      ORDER BY c.created_at, q.attempts, q.phone
      LIMIT 1 FOR UPDATE OF q SKIP LOCKED
    )
    UPDATE campaign_recipients r
    SET status = 'sending', attempts = r.attempts + 1, claimed_at = now()
    FROM n
    JOIN campaigns own ON own.id = n.campaign_id
    JOIN wa_templates t ON t.id = own.template_id
    WHERE r.campaign_id = n.campaign_id AND r.phone = n.phone AND r.status = 'queued'
    RETURNING r.campaign_id, r.phone, r.first_name, r.attempts, t.name, t.uses_name, t.image_url`;
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    campaignId: Number(row.campaign_id),
    phone: row.phone as string,
    firstName: row.first_name as string,
    templateName: row.name as string,
    usesName: row.uses_name as boolean,
    imageUrl: (row.image_url as string | null) ?? null,
    attempts: Number(row.attempts),
  };
}

/** What Meta confirmed is the truth, so this also applies to a person marked unknown. */
export async function markSent(r: Recipient, messageId: string): Promise<void> {
  await sql`
    UPDATE campaign_recipients
    SET status = 'sent', whatsapp_message_id = ${messageId}, sent_at = now(),
        error_code = NULL, last_error = ''
    WHERE campaign_id = ${r.campaignId} AND phone = ${r.phone} AND attempts = ${r.attempts}::int
      AND status IN ('sending','unknown')`;
}

/** A trial campaign "sent" the message to nobody. */
export async function markTrial(r: Recipient): Promise<void> {
  await sql`
    UPDATE campaign_recipients SET status = 'dry_run'
    WHERE campaign_id = ${r.campaignId} AND phone = ${r.phone} AND attempts = ${r.attempts}::int
      AND status = 'sending'`;
}

export async function markFailed(r: Recipient, note: string, code: number | null): Promise<void> {
  await sql`
    UPDATE campaign_recipients SET status = 'failed', last_error = ${note}, error_code = ${code}
    WHERE campaign_id = ${r.campaignId} AND phone = ${r.phone} AND attempts = ${r.attempts}::int
      AND status = 'sending'`;
}

export async function markUnknown(r: Recipient, note: string): Promise<void> {
  await sql`
    UPDATE campaign_recipients SET status = 'unknown', last_error = ${note}, error_code = NULL
    WHERE campaign_id = ${r.campaignId} AND phone = ${r.phone} AND attempts = ${r.attempts}::int
      AND status = 'sending'`;
}

/**
 * Back to the queue, or failed once the claims have used up MAX_ATTEMPTS. Nobody
 * queues in a campaign that was ended meanwhile: it lets the person go.
 */
export async function requeue(r: Recipient, note: string, code: number | null): Promise<void> {
  await sql`
    UPDATE campaign_recipients
    SET status = CASE WHEN attempts >= ${MAX_ATTEMPTS}::int THEN 'failed'
                      WHEN EXISTS (SELECT 1 FROM campaigns c WHERE c.id = campaign_id AND c.status = 'done') THEN 'cancelled'
                      ELSE 'queued' END,
        last_error = ${note}, error_code = ${code}
    WHERE campaign_id = ${r.campaignId} AND phone = ${r.phone} AND attempts = ${r.attempts}::int
      AND status = 'sending'`;
}

/** Nobody knows if a person stuck in sending for over 10 minutes got the message: unknown, never retried. */
export async function expireStuck(): Promise<number> {
  const rows = await sql`
    UPDATE campaign_recipients SET status = 'unknown', last_error = ${STUCK_NOTE}, error_code = NULL
    WHERE status = 'sending' AND claimed_at < now() - interval '10 minutes'
    RETURNING phone`;
  return rows.length;
}

/** Queued people of every campaign that is not done, paused ones included. */
export async function skipOptedOut(): Promise<number> {
  const rows = await sql`
    UPDATE campaign_recipients r SET status = 'skipped'
    FROM campaigns c
    WHERE c.id = r.campaign_id AND c.status <> 'done' AND r.status = 'queued'
      AND EXISTS (SELECT 1 FROM wa_opt_outs o WHERE o.phone = r.phone)
    RETURNING r.phone`;
  return rows.length;
}

/**
 * Whoever came back to the queue in the very moment a campaign was ended. Nobody
 * would ever send to them there, and they would count as reached.
 */
export async function cancelLeftBehind(): Promise<number> {
  const rows = await sql`
    UPDATE campaign_recipients r SET status = 'cancelled'
    FROM campaigns c
    WHERE c.id = r.campaign_id AND c.status = 'done' AND r.status = 'queued'
    RETURNING r.phone`;
  return rows.length;
}

/** Sends started in the last 24 hours that count against the daily cap. */
export async function usedInLastDay(dryRun: boolean): Promise<number> {
  const rows = await sql`
    SELECT count(*) AS n FROM campaign_recipients r JOIN campaigns c ON c.id = r.campaign_id
    WHERE c.dry_run = ${dryRun} AND r.claimed_at > now() - interval '24 hours'
      AND r.status IN ('sending','sent','dry_run','unknown')`;
  return Number(rows[0].n);
}

export async function finishDrained(dryRun: boolean): Promise<void> {
  await sql`
    UPDATE campaigns c SET status = 'done', finished_at = now()
    WHERE c.status = 'sending' AND c.dry_run = ${dryRun}
      AND NOT EXISTS (
        SELECT 1 FROM campaign_recipients r
        WHERE r.campaign_id = c.id AND r.status IN ('queued','sending'))`;
}

export async function pauseCampaign(id: number, note: string): Promise<boolean> {
  const rows = await sql`
    UPDATE campaigns SET status = 'paused', note = ${note}
    WHERE id = ${id} AND status = 'sending' RETURNING id`;
  return rows.length > 0;
}

export async function resumeCampaign(id: number): Promise<boolean> {
  const rows = await sql`
    UPDATE campaigns SET status = 'sending', note = ''
    WHERE id = ${id} AND status = 'paused' RETURNING id`;
  return rows.length > 0;
}

/**
 * Ends a stopped campaign for good. Whoever still waited got nothing and is let
 * go, so a later campaign of the message reaches them.
 */
export async function finishCampaign(id: number): Promise<boolean> {
  const rows = await sql`
    WITH ended AS (
      UPDATE campaigns SET status = 'done', note = '', finished_at = now()
      WHERE id = ${id} AND status = 'paused' RETURNING id
    ),
    let_go AS (
      UPDATE campaign_recipients SET status = 'cancelled'
      WHERE campaign_id IN (SELECT id FROM ended) AND status = 'queued'
    )
    SELECT id FROM ended`;
  return rows.length > 0;
}

interface CampaignSqlRow {
  id: string | number;
  template_id: string | number;
  title: string;
  status: CampaignStatus;
  dry_run: boolean;
  note: string;
  created_at: string | Date;
  finished_at: string | Date | null;
  settling: boolean;
  waiting: string | number;
  sent: string | number;
  trial: string | number;
  failed: string | number;
  unknown: string | number;
  skipped: string | number;
  cancelled: string | number;
}

/** Years of sends. A message whose sends fall off this list would look as if it was never sent. */
const LIST_LIMIT = 500;

export async function listCampaigns(): Promise<CampaignRow[]> {
  const rows = (await sql`
    SELECT c.id, c.template_id, t.title, c.status, c.dry_run, c.note, c.created_at, c.finished_at,
      (c.status = 'done' AND c.finished_at IS NOT NULL
        AND c.finished_at > now() - interval '10 minutes') AS settling,
      count(*) FILTER (WHERE r.status IN ('queued','sending')) AS waiting,
      count(*) FILTER (WHERE r.status = 'sent') AS sent,
      count(*) FILTER (WHERE r.status = 'dry_run') AS trial,
      count(*) FILTER (WHERE r.status = 'failed') AS failed,
      count(*) FILTER (WHERE r.status = 'unknown') AS unknown,
      count(*) FILTER (WHERE r.status = 'skipped') AS skipped,
      count(*) FILTER (WHERE r.status = 'cancelled') AS cancelled
    FROM campaigns c
    JOIN wa_templates t ON t.id = c.template_id
    LEFT JOIN campaign_recipients r ON r.campaign_id = c.id
    GROUP BY c.id, t.title
    ORDER BY c.created_at DESC, c.id DESC
    LIMIT ${LIST_LIMIT}`) as CampaignSqlRow[];
  return rows.map((row) => ({
    id: Number(row.id),
    messageId: Number(row.template_id),
    title: row.title,
    status: row.status,
    dryRun: row.dry_run,
    note: row.note,
    createdAt: new Date(row.created_at).toISOString(),
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
    settling: row.settling,
    counts: {
      waiting: Number(row.waiting),
      sent: Number(row.sent),
      trial: Number(row.trial),
      failed: Number(row.failed),
      unknown: Number(row.unknown),
      skipped: Number(row.skipped),
      cancelled: Number(row.cancelled),
    },
  }));
}

/** The campaign and person of a message Meta accepted and nobody has reported failed yet. */
export async function findSentMessage(wamid: string): Promise<{ campaignId: number; phone: string } | null> {
  const rows = await sql`
    SELECT campaign_id, phone FROM campaign_recipients
    WHERE whatsapp_message_id = ${wamid} AND status = 'sent' LIMIT 1`;
  if (rows.length === 0) return null;
  return { campaignId: Number(rows[0].campaign_id), phone: rows[0].phone as string };
}

/** The person a late report was about, and what became of them. */
export interface UndeliveredPerson {
  campaignId: number;
  phone: string;
  status: 'queued' | 'failed';
}

function undeliveredPerson(rows: Record<string, unknown>[]): UndeliveredPerson | null {
  if (rows.length === 0) return null;
  const [row] = rows;
  return {
    campaignId: Number(row.campaign_id),
    phone: row.phone as string,
    status: row.status as UndeliveredPerson['status'],
  };
}

const undeliveredNote = (code: number | null): string =>
  code === null ? 'Meta דיווחה שההודעה לא נמסרה.' : `Meta דיווחה שההודעה לא נמסרה (קוד ${code}).`;

/**
 * Meta reported, after accepting it, that the message was not delivered. Only a
 * row still in status sent changes, so a repeated report changes nothing.
 */
export async function failSentMessage(wamid: string, code: number | null): Promise<UndeliveredPerson | null> {
  return undeliveredPerson(await sql`
    UPDATE campaign_recipients
    SET status = 'failed', error_code = ${code}::int, last_error = ${undeliveredNote(code)}
    WHERE whatsapp_message_id = ${wamid} AND status = 'sent'
    RETURNING campaign_id, phone, status`);
}

/**
 * The same report, when the reason is the account (no payment method, a lock):
 * nobody can be reached, so the campaign pauses with `note`, and the person waits
 * in it again, or is failed after MAX_ATTEMPTS claims. A finished campaign opens
 * again for this. It stays finished, and the person is failed, when the owner
 * ended it early, or when another campaign of the same message and mode is open:
 * the index allows one.
 *
 * One statement, pause first. The campaign and the person change together or not
 * at all: nobody is left waiting in a finished campaign, and after a failed write
 * Meta's repeated report does the whole job. Only a row in status sent counts, as
 * above: the old message id stays on a person who waits or is being sent to again.
 */
export async function pauseAndRequeueSent(
  wamid: string,
  code: number,
  note: string,
): Promise<UndeliveredPerson | null> {
  return undeliveredPerson(await sql`
    WITH held AS (
      UPDATE campaigns c SET status = 'paused', note = ${note}, finished_at = NULL
      FROM campaign_recipients s
      WHERE s.whatsapp_message_id = ${wamid} AND s.status = 'sent' AND c.id = s.campaign_id
        AND (c.status <> 'done' OR NOT EXISTS (
          SELECT 1 FROM campaigns other
          WHERE other.template_id = c.template_id AND other.dry_run = c.dry_run
            AND other.id <> c.id AND other.status <> 'done')
          AND NOT EXISTS (
            SELECT 1 FROM campaign_recipients gone
            WHERE gone.campaign_id = c.id AND gone.status = 'cancelled'))
      RETURNING c.id
    )
    UPDATE campaign_recipients r
    SET status = CASE WHEN EXISTS (SELECT 1 FROM held) AND r.attempts < ${MAX_ATTEMPTS}::int
                      THEN 'queued' ELSE 'failed' END,
        sent_at = CASE WHEN EXISTS (SELECT 1 FROM held) THEN NULL ELSE r.sent_at END,
        error_code = ${code}::int, last_error = ${undeliveredNote(code)}
    WHERE r.whatsapp_message_id = ${wamid} AND r.status = 'sent'
    RETURNING r.campaign_id, r.phone, r.status`);
}
