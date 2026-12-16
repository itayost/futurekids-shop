import { describeError } from '@/lib/cart-sequence/redact';
import { isQuietHours } from '@/lib/quiet-hours';
import { PAUSE_NOTE, UNKNOWN_NOTE, type ClaimedEmail } from './campaigns';
import { campaignUnsubscribeUrl, clickUrl } from './links';
import { renderCampaignEmail } from './render';
import { REQUEST_TIMEOUT_MS, type BatchResult, type OutgoingEmail } from './resend-batch';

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
  stopped: 'rate-limited' | 'quota' | 'auth' | 'unknown' | 'bounces' | 'deadline' | null;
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
  /** False while a real send cannot go (see isSenderReady): real sends wait, dry runs go on. */
  senderReady: boolean;
  /** The clock: quiet hours and the last moment a call to Resend may start. */
  now?: () => Date;
  newKey?: () => string;
  logger?: Pick<Console, 'info' | 'warn' | 'error'>;
}

/** The cron route's maxDuration: the platform stops the function this long after it began. */
export const FUNCTION_LIMIT_MS = 60_000;

/** Room kept after the last call to Resend for the writes that record its answer and close the run. */
export const WRITE_MARGIN_MS = 5_000;

/**
 * No call to Resend (first try or retry, batch or single) starts later than this after
 * the run began: it may take the whole fetch timeout, and the writes after it must still
 * end inside the function's limit. 60 - 20 - 5 = 35 seconds.
 */
export const LAST_SEND_START_MS = FUNCTION_LIMIT_MS - REQUEST_TIMEOUT_MS - WRITE_MARGIN_MS;

/** Notes written on people who go back to the queue. No addresses. */
const REQUEUE_NOTE = {
  rateLimited: 'Resend ביקש להאט. ננסה שוב בדקה הבאה.',
  quota: 'נגמרה מכסת המיילים ב-Resend. ננסה שוב כשהשליחה תימשך.',
  auth: 'Resend לא קיבל את מפתח השליחה. ננסה שוב כשהשליחה תימשך.',
  deadline: 'לא נשאר זמן בריצה הזאת. ננסה שוב בדקה הבאה.',
  afterUnknown: 'מייל קודם באותה מנה לא קיבל תשובה ברורה. ננסה שוב בדקה הבאה.',
} as const;

type Stop = Exclude<EmailDrainSummary['stopped'], 'unknown' | 'bounces' | 'deadline' | null>;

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
  now: () => Date;
  /** Epoch ms of the last moment a call to Resend may start (LAST_SEND_START_MS after the run began). */
  lastSendStart: number;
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

  const startedAt = now();
  if (isQuietHours(startedAt)) return { ...summary, held: 'quiet' };
  if (!deps.dryRun && !deps.senderReady) return { ...summary, held: 'sender' };

  const ctx: Context = {
    deps,
    summary,
    key: (deps.newKey ?? (() => crypto.randomUUID()))(),
    now,
    lastSendStart: startedAt.getTime() + LAST_SEND_START_MS,
  };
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

  if (!canStartSend(ctx)) {
    summary.stopped = 'deadline';
    return requeueRest(ctx, rows, REQUEUE_NOTE.deadline);
  }
  const emails = rows.map(toOutgoing);
  const first = await deps.send(emails, ctx.key);
  if (first.kind === 'invalid') return sendOneByOne(ctx, rows, emails);
  if (first.kind === 'unknown') {
    // Too late for a retry: the batch stays unknown, as when the retry also fails.
    if (!canStartSend(ctx)) return recordUnknown(ctx, rows);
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

/** True while a call to Resend that takes the whole fetch timeout still leaves room for the writes after it. */
const canStartSend = (ctx: Context): boolean => ctx.now().getTime() <= ctx.lastSendStart;

/** The people not tried in this run go back to the queue; Resend sent them nothing. */
async function requeueRest(ctx: Context, rest: ClaimedEmail[], note: string): Promise<void> {
  if (rest.length > 0) await ctx.deps.store.requeue(rest, note);
}

/**
 * One email; after an unknown answer, asked once more with the same key while a call may
 * still start. The first try may have gone out, so only a sent retry settles it: any other
 * answer keeps the first try's unknown, and the person is never queued again.
 */
async function sendSingle(ctx: Context, email: OutgoingEmail, key: string): Promise<BatchResult> {
  const first = await ctx.deps.send([email], key);
  if (first.kind !== 'unknown' || !canStartSend(ctx)) return first;
  const retry = await ctx.deps.send([email], key);
  return retry.kind === 'sent' ? retry : first;
}

/**
 * Each email alone, so one bad address fails by itself. Keys are `${key}/${index}`.
 * Stops before a single that may not start in time (LAST_SEND_START_MS), and after the
 * first single whose outcome is unknown: the people not tried go back to the queue, so
 * none of them is left in sending.
 */
async function sendOneByOne(ctx: Context, rows: ClaimedEmail[], emails: OutgoingEmail[]): Promise<void> {
  const { deps, summary } = ctx;
  for (let i = 0; i < rows.length; i += 1) {
    if (!canStartSend(ctx)) {
      summary.stopped = 'deadline';
      return requeueRest(ctx, rows.slice(i), REQUEUE_NOTE.deadline);
    }
    const result = await sendSingle(ctx, emails[i], `${ctx.key}/${i}`);
    if (result.kind === 'unknown') {
      await recordUnknown(ctx, [rows[i]]);
      return requeueRest(ctx, rows.slice(i + 1), REQUEUE_NOTE.afterUnknown);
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
