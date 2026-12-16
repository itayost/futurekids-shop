import { describeError } from '@/lib/cart-sequence/redact';
import { isQuietHours } from '@/lib/quiet-hours';
import { PAUSE_NOTE, UNKNOWN_NOTE, type ClaimedEmail } from './campaigns';
import { campaignUnsubscribeUrl, clickUrl } from './links';
import { renderCampaignEmail } from './render';
import type { BatchResult, OutgoingEmail } from './resend-batch';

type Campaigns = typeof import('./campaigns');

/** Only what the loop calls, so a test can supply a small fake. */
export type EmailCampaignStore = Pick<
  Campaigns,
  | 'expireStuck'
  | 'skipRefused'
  | 'pauseIfBouncing'
  | 'claimBatch'
  | 'markSent'
  | 'markTrial'
  | 'markFailed'
  | 'markUnknown'
  | 'requeue'
  | 'pauseCampaign'
  | 'finishDrained'
>;

export interface EmailDrainSummary {
  held: 'quiet' | 'sender' | null;
  stopped: 'rate-limited' | 'quota' | 'auth' | 'unknown' | 'bounces' | null;
  sent: number;
  trial: number;
  failed: number;
  unknown: number;
}

export interface EmailDrainDeps {
  store: EmailCampaignStore;
  send(emails: OutgoingEmail[], key: string): Promise<BatchResult>;
  dryRun: boolean;
  batchSize: number;
  /** False while the shop's postal address is missing: real sends wait, dry runs go on. */
  senderReady: boolean;
  now?: () => Date;
  newKey?: () => string;
  logger?: Pick<Console, 'info' | 'warn' | 'error'>;
}

/** Notes written on people who go back to the queue. No addresses. */
const REQUEUE_NOTE = {
  rateLimited: 'Resend ביקש להאט. ננסה שוב בדקה הבאה.',
  quota: 'נגמרה מכסת המיילים ב-Resend. ננסה שוב כשהשליחה תימשך.',
  auth: 'Resend לא קיבל את מפתח השליחה. ננסה שוב כשהשליחה תימשך.',
} as const;

type Stop = Exclude<EmailDrainSummary['stopped'], 'unknown' | 'bounces' | null>;

/** The ways a result ends the run with the people sent back to the queue. */
interface Halt {
  stop: Stop;
  note: string;
  /** Pause note for the campaigns, when the problem will not pass by itself. */
  pause: string | null;
}

function haltFor(result: BatchResult): Halt | null {
  switch (result.kind) {
    case 'rate-limited':
      return { stop: 'rate-limited', note: REQUEUE_NOTE.rateLimited, pause: null };
    case 'quota':
      return {
        stop: 'quota',
        note: REQUEUE_NOTE.quota,
        pause: result.period === 'daily' ? PAUSE_NOTE.quotaDaily : PAUSE_NOTE.quotaMonthly,
      };
    case 'auth':
    case 'not-configured':
      return { stop: 'auth', note: REQUEUE_NOTE.auth, pause: PAUSE_NOTE.auth };
    default:
      return null;
  }
}

interface Context {
  deps: EmailDrainDeps;
  summary: EmailDrainSummary;
  key: string;
}

function toOutgoing(row: ClaimedEmail): OutgoingEmail {
  const rendered = renderCampaignEmail({
    content: row.content,
    firstName: row.firstName,
    links: {
      click: clickUrl(row.campaignId, row.email),
      unsubscribe: campaignUnsubscribeUrl(row.email, row.campaignId),
    },
    kind: 'real',
  });
  return { to: row.email, toName: row.firstName, ...rendered, campaignId: row.campaignId };
}

/**
 * One tick of the email sender: housekeeping, the bounce guard, one claim of up
 * to batchSize people, one batch call, and a result written for everyone
 * claimed. Finished campaigns are closed after every run that got past the
 * quiet and sender checks, also after a failure.
 */
export async function drainEmailCampaigns(deps: EmailDrainDeps): Promise<EmailDrainSummary> {
  const log = deps.logger ?? console;
  const now = deps.now ?? (() => new Date());
  const summary: EmailDrainSummary = { held: null, stopped: null, sent: 0, trial: 0, failed: 0, unknown: 0 };

  if (isQuietHours(now())) return { ...summary, held: 'quiet' };
  if (!deps.dryRun && !deps.senderReady) return { ...summary, held: 'sender' };

  const ctx: Context = { deps, summary, key: (deps.newKey ?? (() => crypto.randomUUID()))() };
  try {
    await deps.store.expireStuck();
    await deps.store.skipRefused();
    if (await deps.store.pauseIfBouncing()) {
      summary.stopped = 'bounces';
    } else {
      const rows = await deps.store.claimBatch(deps.batchSize, deps.dryRun);
      if (rows.length > 0) await handle(ctx, rows);
    }
  } catch (error) {
    log.error(`email drain: run failed, ${describeError(error)}`);
    throw error;
  } finally {
    await closeDrained(deps, log);
    log.info(`email drain: ${JSON.stringify(summary)}`);
  }
  return summary;
}

async function closeDrained(deps: EmailDrainDeps, log: Pick<Console, 'error'>): Promise<void> {
  try {
    await deps.store.finishDrained(deps.dryRun);
  } catch (error) {
    log.error(`email drain: could not close finished campaigns, ${describeError(error)}`);
  }
}

async function handle(ctx: Context, rows: ClaimedEmail[]): Promise<void> {
  const { deps, summary } = ctx;
  if (deps.dryRun) {
    await deps.store.markTrial(rows);
    summary.trial += rows.length;
    return;
  }

  const emails = rows.map(toOutgoing);
  const first = await deps.send(emails, ctx.key);
  if (first.kind === 'invalid') return sendOneByOne(ctx, rows, emails);
  if (first.kind === 'unknown') {
    // Same key: if the first call went through, Resend answers with the first result.
    const second = await deps.send(emails, ctx.key);
    if (second.kind === 'sent') return recordSent(ctx, rows, second.ids);
    return recordUnknown(ctx, rows);
  }
  if (first.kind === 'sent') return recordSent(ctx, rows, first.ids);
  return halt(ctx, rows, first);
}

async function recordSent(ctx: Context, rows: ClaimedEmail[], ids: string[]): Promise<void> {
  await ctx.deps.store.markSent(rows, ids);
  ctx.summary.sent += rows.length;
}

async function recordUnknown(ctx: Context, rows: ClaimedEmail[]): Promise<void> {
  await ctx.deps.store.markUnknown(rows, UNKNOWN_NOTE);
  ctx.summary.unknown += rows.length;
  ctx.summary.stopped = 'unknown';
}

/** Requeues the people not yet resolved, pauses their campaigns when needed, ends the run. */
async function halt(ctx: Context, rows: ClaimedEmail[], result: BatchResult): Promise<void> {
  const reason = haltFor(result);
  if (!reason) return;
  const { store } = ctx.deps;
  await store.requeue(rows, reason.note);
  if (reason.pause) {
    for (const id of new Set(rows.map((r) => r.campaignId))) await store.pauseCampaign(id, reason.pause);
  }
  ctx.summary.stopped = reason.stop;
}

/** Each email alone, so one bad address fails by itself. Keys are `${key}/${index}`. */
async function sendOneByOne(ctx: Context, rows: ClaimedEmail[], emails: OutgoingEmail[]): Promise<void> {
  const { deps, summary } = ctx;
  for (let i = 0; i < rows.length; i += 1) {
    const key = `${ctx.key}/${i}`;
    let result = await deps.send([emails[i]], key);
    if (result.kind === 'unknown') {
      result = await deps.send([emails[i]], key);
      if (result.kind !== 'sent') {
        await deps.store.markUnknown([rows[i]], UNKNOWN_NOTE);
        summary.unknown += 1;
        summary.stopped = 'unknown';
        continue;
      }
    }
    if (result.kind === 'sent') {
      await deps.store.markSent([rows[i]], result.ids);
      summary.sent += 1;
    } else if (result.kind === 'invalid') {
      await deps.store.markFailed(rows[i], result.message);
      summary.failed += 1;
    } else {
      return halt(ctx, rows.slice(i), result);
    }
  }
}
