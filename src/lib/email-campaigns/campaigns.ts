import { sql } from '@/lib/db';
import { contentOf } from './drafts';
import type { Audience, EmailContent, EmailResults } from './types';

/** A person and the claim a result belongs to: `attempts` is the value claimBatch returned. */
export interface Recipient {
  campaignId: number;
  email: string;
  attempts: number;
}

export interface ClaimedEmail extends Recipient {
  firstName: string;
  content: EmailContent;
}

export interface StartInput {
  id: number;
  audience: Audience;
  /** The count the shop saw and typed. */
  confirmedCount: number;
  /** The revision the send screen opened with. */
  revision: number;
  dryRun: boolean;
}

export type StartRefusal =
  | { kind: 'not-draft' | 'not-tested' | 'other-open' | 'unclear' }
  | { kind: 'count'; count: number };

/** A person in sending for longer than this may or may not have the email. */
export const STUCK_AFTER_MINUTES = 10;

/** Pause once at least `minSent` people were sent the email and `percent` percent of them bounced. */
export const BOUNCE_GUARD = { minSent: 100, percent: 3 } as const;

export const PAUSE_NOTE = {
  quotaDaily:
    'נגמרה מכסת המיילים היומית ב-Resend. אפשר ללחוץ "להמשיך" מחר, או לשדרג את החבילה ב-Resend ואז ללחוץ "להמשיך".',
  quotaMonthly: 'נגמרה מכסת המיילים החודשית ב-Resend. צריך לשדרג את החבילה ב-Resend ואז ללחוץ "להמשיך".',
  auth: 'Resend לא קיבל את מפתח השליחה או את כתובת השולח. צריך לבדוק את ההגדרות ב-Resend ובשרת, ואז ללחוץ "להמשיך".',
  bounces:
    'הרבה מיילים לא הגיעו לנמענים, ולכן השליחה נעצרה כדי לשמור על מיילי ההזמנות של החנות. כדאי לבדוק את הרשימה לפני שממשיכים.',
} as const;

export const UNKNOWN_NOTE = 'לא ברור אם המייל נשלח. הוא לא יישלח שוב אוטומטית.';

// Postgres unique_violation, and the index that allows one open campaign.
const UNIQUE_VIOLATION = '23505';
const ONE_OPEN_INDEX = 'email_campaigns_one_open';

/** Recipient rows store addresses trimmed and lowercased. */
const normalize = (email: string): string => email.trim().toLowerCase();

/**
 * Who a campaign reaches: club members who never bounced, and for non_buyers
 * nobody with a paid, shipped or delivered order. Addresses are compared trimmed
 * and lowercased, and one address is one person (the row with a first name, then
 * the oldest). An unsubscribe on any written form of the address wins: the
 * unsubscribe upserts the normalized form, and an older row stored as typed stays
 * subscribed. Written once: the count the shop confirms and the people who get
 * queued come from the same fragment.
 */
function audienceOf(audience: Audience) {
  return sql`
    SELECT DISTINCT ON (LOWER(TRIM(m.email)))
      LOWER(TRIM(m.email)) AS email, COALESCE(m.first_name, '') AS first_name
    FROM club_members m
    WHERE m.unsubscribed_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM club_members u
        WHERE LOWER(TRIM(u.email)) = LOWER(TRIM(m.email)) AND u.unsubscribed_at IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM email_bounces b WHERE LOWER(TRIM(b.email)) = LOWER(TRIM(m.email)))
      AND (${audience}::text = 'all' OR NOT EXISTS (
        SELECT 1 FROM orders o
        WHERE LOWER(TRIM(o.email)) = LOWER(TRIM(m.email)) AND o.status IN ('PAID','SHIPPED','DELIVERED')))
    ORDER BY LOWER(TRIM(m.email)), COALESCE(TRIM(m.first_name), '') = '', m.created_at`;
}

/**
 * True for a queued person `q` who may no longer get the email, the negation of
 * the audience: no club row of the address is still subscribed, any row of it is
 * unsubscribed, or the address bounced.
 */
function refused() {
  return sql`(
    NOT EXISTS (SELECT 1 FROM club_members m WHERE LOWER(TRIM(m.email)) = q.email AND m.unsubscribed_at IS NULL)
    OR EXISTS (SELECT 1 FROM club_members m WHERE LOWER(TRIM(m.email)) = q.email AND m.unsubscribed_at IS NOT NULL)
    OR EXISTS (SELECT 1 FROM email_bounces b WHERE LOWER(TRIM(b.email)) = q.email))`;
}

/** FROM and WHERE that pick, as `r`, the rows of exactly these claims. */
function ofClaims(rows: Recipient[]) {
  return sql`
    FROM unnest(${rows.map((x) => x.campaignId)}::bigint[], ${rows.map((x) => x.email)}::text[],
                ${rows.map((x) => x.attempts)}::int[]) AS v(campaign_id, email, attempts)
    WHERE r.campaign_id = v.campaign_id AND r.email = v.email AND r.attempts = v.attempts`;
}

export async function countAudience(audience: Audience): Promise<number> {
  const rows = await sql`SELECT count(*) AS n FROM (${audienceOf(audience)}) a`;
  return Number(rows[0].n);
}

export async function countAudiences(): Promise<{ all: number; nonBuyers: number }> {
  const rows = await sql`
    SELECT (SELECT count(*) FROM (${audienceOf('all')}) a) AS everyone,
           (SELECT count(*) FROM (${audienceOf('non_buyers')}) b) AS non_buyers`;
  return { all: Number(rows[0].everyone), nonBuyers: Number(rows[0].non_buyers) };
}

function isOneOpenConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, constraint } = error as { code?: unknown; constraint?: unknown };
  return code === UNIQUE_VIOLATION && constraint === ONE_OPEN_INDEX;
}

/**
 * One statement: the draft opens and its people are queued together, only when it
 * is still a draft, the revision is current, the count is the one the shop
 * confirmed and above zero, and no campaign is open. A real start also needs that
 * revision to be the one tested; a dry run sends nothing, so it needs no test
 * (the shop address may still be missing, and then no test can be sent). A start that
 * raced another meets the one-open index, which answers false too.
 */
export async function startCampaign(input: StartInput): Promise<boolean> {
  const { id, audience, confirmedCount, revision, dryRun } = input;
  try {
    const rows = await sql`
      WITH people AS (${audienceOf(audience)}),
      started AS (
        UPDATE email_campaigns e
        SET status = 'sending', audience = ${audience}, dry_run = ${dryRun}::boolean,
            started_at = now(), note = ''
        WHERE e.id = ${id} AND e.status = 'draft'
          AND e.revision = ${revision}::int
          AND (${dryRun}::boolean OR e.tested_revision = ${revision}::int)
          AND (SELECT count(*) FROM people) = ${confirmedCount}::int AND ${confirmedCount}::int > 0
          AND NOT EXISTS (SELECT 1 FROM email_campaigns o WHERE o.status IN ('sending','paused'))
        RETURNING e.id
      ),
      queued AS (
        INSERT INTO email_campaign_recipients (campaign_id, email, first_name)
        SELECT started.id, people.email, people.first_name FROM started CROSS JOIN people
      )
      SELECT id FROM started`;
    return rows.length > 0;
  } catch (error) {
    if (isOneOpenConflict(error)) return false;
    throw error;
  }
}

/** The first name of the club member with this address, or '' when there is none. */
export async function memberFirstName(email: string): Promise<string> {
  const rows = await sql`
    SELECT COALESCE(first_name, '') AS first_name FROM club_members
    WHERE LOWER(TRIM(email)) = ${normalize(email)}
    ORDER BY COALESCE(TRIM(first_name), '') = '', created_at
    LIMIT 1`;
  return rows.length > 0 ? String(rows[0].first_name) : '';
}

/** Why startCampaign answered false, checked in the order the shop can act on. */
export async function whyNotStarted(input: StartInput): Promise<StartRefusal> {
  const rows = await sql`SELECT status, revision, tested_revision FROM email_campaigns WHERE id = ${input.id}`;
  const row = rows[0];
  if (!row || row.status !== 'draft') return { kind: 'not-draft' };
  if (Number(row.revision) !== input.revision) return input.dryRun ? { kind: 'unclear' } : { kind: 'not-tested' };
  const isTested = row.tested_revision != null && Number(row.tested_revision) === input.revision;
  if (!input.dryRun && !isTested) return { kind: 'not-tested' };
  if (await openCampaign()) return { kind: 'other-open' };
  const count = await countAudience(input.audience);
  if (count !== input.confirmedCount || count === 0) return { kind: 'count', count };
  return { kind: 'unclear' };
}

/**
 * Hands out up to `limit` queued people of the sending campaign of this mode,
 * never one who unsubscribed or bounced since the start, and counts the attempt.
 * Two runs at once skip each other's rows, so nobody is handed out twice.
 */
export async function claimBatch(limit: number, dryRun: boolean): Promise<ClaimedEmail[]> {
  const rows = await sql`
    WITH n AS MATERIALIZED (
      SELECT q.campaign_id, q.email FROM email_campaign_recipients q
      JOIN email_campaigns c ON c.id = q.campaign_id
      WHERE q.status = 'queued' AND c.status = 'sending' AND c.dry_run = ${dryRun}
        AND NOT ${refused()}
      ORDER BY c.started_at, q.email
      LIMIT ${limit}::int FOR UPDATE OF q SKIP LOCKED
    )
    UPDATE email_campaign_recipients r
    SET status = 'sending', attempts = r.attempts + 1, claimed_at = now()
    FROM n
    JOIN email_campaigns e ON e.id = n.campaign_id
    WHERE r.campaign_id = n.campaign_id AND r.email = n.email AND r.status = 'queued'
    RETURNING r.campaign_id, r.email, r.first_name, r.attempts,
              e.name, e.subject, e.preheader, e.headline, e.body, e.button_label, e.button_url, e.image_url`;
  return rows.map((row) => ({
    campaignId: Number(row.campaign_id),
    email: row.email as string,
    attempts: Number(row.attempts),
    firstName: row.first_name as string,
    content: contentOf(row),
  }));
}

/**
 * `ids[i]` is the Resend id of `rows[i]`. What Resend confirmed is the truth, so
 * this also applies to a person marked unknown by the same claim.
 */
export async function markSent(rows: Recipient[], ids: string[]): Promise<void> {
  if (rows.length !== ids.length) throw new Error(`markSent: ${rows.length} rows but ${ids.length} ids`);
  if (rows.length === 0) return;
  await sql`
    UPDATE email_campaign_recipients r
    SET status = 'sent', resend_id = v.resend_id, sent_at = now(), last_error = ''
    FROM unnest(${rows.map((x) => x.campaignId)}::bigint[], ${rows.map((x) => x.email)}::text[],
                ${rows.map((x) => x.attempts)}::int[], ${ids}::text[]) AS v(campaign_id, email, attempts, resend_id)
    WHERE r.campaign_id = v.campaign_id AND r.email = v.email AND r.attempts = v.attempts
      AND r.status IN ('sending','unknown')`;
}

/** A dry run "sent" the email to nobody. */
export async function markTrial(rows: Recipient[]): Promise<void> {
  if (rows.length === 0) return;
  await sql`UPDATE email_campaign_recipients r SET status = 'dry_run' ${ofClaims(rows)} AND r.status = 'sending'`;
}

export async function markFailed(row: Recipient, note: string): Promise<void> {
  await sql`
    UPDATE email_campaign_recipients r SET status = 'failed', last_error = ${note}
    ${ofClaims([row])} AND r.status = 'sending'`;
}

/** Nobody knows whether these got the email: never sent again automatically. */
export async function markUnknown(rows: Recipient[], note: string): Promise<void> {
  if (rows.length === 0) return;
  await sql`
    UPDATE email_campaign_recipients r SET status = 'unknown', last_error = ${note}
    ${ofClaims(rows)} AND r.status = 'sending'`;
}

/**
 * Back to the queue. Every requeue follows an answer where Resend sent nothing,
 * so nobody is ever failed for it: the person waits for a healthy run. The
 * claim token (`attempts`) keeps going up. In a campaign stopped meanwhile nobody
 * queues again: the person is cancelled, as stopCampaign did with the others.
 */
export async function requeue(rows: Recipient[], note: string): Promise<void> {
  if (rows.length === 0) return;
  await sql`
    UPDATE email_campaign_recipients r
    SET status = CASE WHEN EXISTS (SELECT 1 FROM email_campaigns c WHERE c.id = r.campaign_id AND c.status = 'done')
                        THEN 'cancelled'
                      ELSE 'queued' END,
        last_error = ${note}
    ${ofClaims(rows)} AND r.status = 'sending'`;
}

/** People in sending for over STUCK_AFTER_MINUTES become unknown, never queued again. */
export async function expireStuck(): Promise<number> {
  const rows = await sql`
    UPDATE email_campaign_recipients SET status = 'unknown', last_error = ${UNKNOWN_NOTE}
    WHERE status = 'sending' AND claimed_at < now() - ${STUCK_AFTER_MINUTES}::int * interval '1 minute'
    RETURNING campaign_id`;
  return rows.length;
}

/** Queued people who unsubscribed or bounced since the start, in every campaign not done. */
export async function skipRefused(): Promise<number> {
  const rows = await sql`
    UPDATE email_campaign_recipients q SET status = 'skipped'
    FROM email_campaigns c
    WHERE c.id = q.campaign_id AND c.status <> 'done' AND q.status = 'queued' AND ${refused()}
    RETURNING q.campaign_id`;
  return rows.length;
}

/**
 * Pauses the sending campaign once too many of the people sent to bounced.
 * After a resume only the sends since then count (bounce_guard_from), so the
 * bounces that caused the pause do not pause it again at the next run.
 */
export async function pauseIfBouncing(): Promise<boolean> {
  const rows = await sql`
    WITH tally AS (
      SELECT r.campaign_id,
             count(*) FILTER (WHERE r.status = 'sent') AS sent,
             count(r.bounced_at) AS bounced
      FROM email_campaign_recipients r JOIN email_campaigns c ON c.id = r.campaign_id
      WHERE c.status = 'sending'
        AND (c.bounce_guard_from IS NULL OR r.sent_at > c.bounce_guard_from)
      GROUP BY r.campaign_id
    )
    UPDATE email_campaigns e SET status = 'paused', note = ${PAUSE_NOTE.bounces}
    FROM tally t
    WHERE e.id = t.campaign_id AND e.status = 'sending'
      AND t.sent >= ${BOUNCE_GUARD.minSent}::int
      AND t.bounced * 100 >= t.sent * ${BOUNCE_GUARD.percent}::int
    RETURNING e.id`;
  return rows.length > 0;
}

/**
 * A sending campaign of this mode with nobody queued or in sending is done. In the
 * same statement, whoever a requeue put back into a campaign in the very moment it
 * was stopped is cancelled, in either mode: nobody sends from a done campaign, so
 * they would wait forever.
 */
export async function finishDrained(dryRun: boolean): Promise<void> {
  await sql`
    WITH left_behind AS (
      UPDATE email_campaign_recipients r SET status = 'cancelled'
      FROM email_campaigns d
      WHERE d.id = r.campaign_id AND d.status = 'done' AND r.status = 'queued'
    )
    UPDATE email_campaigns c SET status = 'done', finished_at = now()
    WHERE c.status = 'sending' AND c.dry_run = ${dryRun}
      AND NOT EXISTS (
        SELECT 1 FROM email_campaign_recipients r
        WHERE r.campaign_id = c.id AND r.status IN ('queued','sending'))`;
}

export async function pauseCampaign(id: number, note: string): Promise<boolean> {
  const rows = await sql`
    UPDATE email_campaigns SET status = 'paused', note = ${note}
    WHERE id = ${id} AND status = 'sending' RETURNING id`;
  return rows.length > 0;
}

/** Back to sending. The bounce guard starts counting again from now. */
export async function resumeCampaign(id: number): Promise<boolean> {
  const rows = await sql`
    UPDATE email_campaigns SET status = 'sending', note = '', bounce_guard_from = now()
    WHERE id = ${id} AND status = 'paused' RETURNING id`;
  return rows.length > 0;
}

/**
 * Ends an open campaign for good: whoever still waited is cancelled. People in
 * sending are left for the run that claimed them. The number cancelled, or null
 * when the campaign was not open.
 */
export async function stopCampaign(id: number): Promise<number | null> {
  const rows = await sql`
    WITH ended AS (
      UPDATE email_campaigns SET status = 'done', note = '', finished_at = now()
      WHERE id = ${id} AND status IN ('sending','paused') RETURNING id
    ),
    let_go AS (
      UPDATE email_campaign_recipients SET status = 'cancelled'
      WHERE campaign_id IN (SELECT id FROM ended) AND status = 'queued'
      RETURNING campaign_id
    )
    SELECT ended.id, (SELECT count(*) FROM let_go) AS cancelled FROM ended`;
  return rows.length > 0 ? Number(rows[0].cancelled) : null;
}

export async function openCampaign(): Promise<{ id: number; status: 'sending' | 'paused'; note: string } | null> {
  const rows = await sql`
    SELECT id, status, note FROM email_campaigns WHERE status IN ('sending','paused') ORDER BY id LIMIT 1`;
  if (rows.length === 0) return null;
  return { id: Number(rows[0].id), status: rows[0].status as 'sending' | 'paused', note: rows[0].note as string };
}

/** Where the button of a started campaign leads. Taken from the table, never from a link. */
export async function buttonTarget(id: number): Promise<string | null> {
  const rows = await sql`SELECT button_url FROM email_campaigns WHERE id = ${id} AND status <> 'draft'`;
  return rows.length > 0 ? (rows[0].button_url as string) : null;
}

export async function emailResults(id: number): Promise<EmailResults> {
  const rows = await sql`
    SELECT count(*) AS total,
           count(*) FILTER (WHERE status = 'sent') AS sent,
           count(*) FILTER (WHERE status = 'dry_run') AS dry_run,
           count(*) FILTER (WHERE status = 'failed') AS failed,
           count(*) FILTER (WHERE status = 'unknown') AS unknown,
           count(*) FILTER (WHERE status = 'skipped') AS skipped,
           count(*) FILTER (WHERE status = 'cancelled') AS cancelled,
           count(bounced_at) AS bounced,
           count(clicked_at) AS clicked,
           count(unsubscribed_at) AS unsubscribed,
           count(complained_at) AS complained,
           count(*) FILTER (WHERE unsubscribed_at IS NOT NULL OR complained_at IS NOT NULL) AS removed
    FROM email_campaign_recipients WHERE campaign_id = ${id}`;
  const r = rows[0];
  return {
    total: Number(r.total),
    sent: Number(r.sent),
    dryRun: Number(r.dry_run),
    failed: Number(r.failed),
    unknown: Number(r.unknown),
    skipped: Number(r.skipped),
    cancelled: Number(r.cancelled),
    bounced: Number(r.bounced),
    clicked: Number(r.clicked),
    unsubscribed: Number(r.unsubscribed),
    complained: Number(r.complained),
    removed: Number(r.removed),
  };
}

/** The first click only. An unknown campaign or address changes nothing. */
export async function recordClick(campaignId: number, email: string): Promise<void> {
  await sql`
    UPDATE email_campaign_recipients SET clicked_at = now()
    WHERE campaign_id = ${campaignId} AND email = ${normalize(email)} AND clicked_at IS NULL`;
}

/** The person's row in the campaign whose link they used. An unknown pair changes nothing. */
export async function recordUnsubscribe(campaignId: number, email: string): Promise<void> {
  await sql`
    UPDATE email_campaign_recipients SET unsubscribed_at = now()
    WHERE campaign_id = ${campaignId} AND email = ${normalize(email)} AND unsubscribed_at IS NULL`;
}
