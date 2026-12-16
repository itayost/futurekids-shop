import { describeError } from '@/lib/cart-sequence/redact';
import { isWhatsAppQuietHours } from '@/lib/quiet-hours';
import type { TemplateSendInput, WhatsAppClient } from '@/lib/whatsapp/client';
import { firstNameParameter } from '@/lib/whatsapp/first-name';
import { WhatsAppSendError } from '@/lib/whatsapp/graph';
import { maskPhone } from '@/lib/whatsapp/phone';
import type { ClaimedRecipient } from './campaigns';
import { failureKind, pauseNote } from './failures';

type Campaigns = typeof import('./campaigns');

/** Only what the loop calls, so a test can supply a small fake. */
export type CampaignStore = Pick<
  Campaigns,
  | 'expireStuck'
  | 'skipOptedOut'
  | 'cancelLeftBehind'
  | 'usedInLastDay'
  | 'claimNext'
  | 'markSent'
  | 'markTrial'
  | 'markFailed'
  | 'markUnknown'
  | 'requeue'
  | 'pauseCampaign'
  | 'finishDrained'
>;

export interface DrainSummary {
  held: 'quiet' | 'cap' | null;
  stopped: 'retry-later' | 'account' | 'unknown' | 'quiet' | 'time' | null;
  sent: number;
  trial: number;
  failed: number;
  unknown: number;
}

export interface DrainDeps {
  store: CampaignStore;
  whatsapp: Pick<WhatsAppClient, 'sendTemplate'>;
  recordBlock(phone: string): Promise<void>;
  dryRun: boolean;
  sendsPerMinute: number;
  dailyCap: number;
  now?: () => Date;
  clock?: () => number;
  /** Counted from the start of the run, housekeeping included. Leaves room inside maxDuration = 60. */
  budgetMs?: number;
  logger?: Pick<Console, 'info' | 'warn' | 'error'>;
}

const TEMPLATE_LANGUAGE = 'he';
const DEFAULT_BUDGET_MS = 30_000;
const MAX_NOTE_LENGTH = 300;

type Stop = NonNullable<DrainSummary['stopped']>;

/** One mapping for campaigns and for the test send of one message. */
export function templateSendInput(
  r: Pick<ClaimedRecipient, 'phone' | 'firstName' | 'templateName' | 'usesName' | 'imageUrl'>,
): TemplateSendInput {
  return {
    to: r.phone,
    templateName: r.templateName,
    language: TEMPLATE_LANGUAGE,
    bodyParameters: r.usesName ? [firstNameParameter(r.firstName)] : [],
    ...(r.imageUrl ? { headerImageUrl: r.imageUrl } : {}),
  };
}

interface Context {
  deps: DrainDeps;
  startedAt: number;
  log: Pick<Console, 'info' | 'warn' | 'error'>;
  summary: DrainSummary;
  claimed: number;
}

const note = (text: string): string => text.slice(0, MAX_NOTE_LENGTH);

/**
 * One tick of the campaign sender. Nothing runs in quiet hours. Otherwise
 * stuck, opted-out and left-behind people are tidied, then people are claimed one at a
 * time up to min(rate, cap left), and finished campaigns are closed, also
 * after a stop. Each claim gets one result write and is never repeated.
 */
export async function drainCampaigns(deps: DrainDeps): Promise<DrainSummary> {
  const log = deps.logger ?? console;
  const now = deps.now ?? (() => new Date());
  const summary: DrainSummary = { held: null, stopped: null, sent: 0, trial: 0, failed: 0, unknown: 0 };

  if (isWhatsAppQuietHours(now())) return { ...summary, held: 'quiet' };

  const clock = deps.clock ?? Date.now;
  const ctx: Context = { deps, startedAt: clock(), log, summary, claimed: 0 };
  try {
    await deps.store.expireStuck();
    await deps.store.skipOptedOut();
    await deps.store.cancelLeftBehind();
    const used = await deps.store.usedInLastDay(deps.dryRun);
    const allowance = Math.min(deps.sendsPerMinute, deps.dailyCap - used);
    if (allowance <= 0) summary.held = 'cap';
    else await drainPeople(ctx, allowance, now);
  } finally {
    await closeDrained(ctx);
    // Also when the loop threw after people were sent to: the line is how they are found.
    if (ctx.claimed > 0 || summary.stopped) log.info(`campaign drain: ${JSON.stringify(summary)}`);
  }
  return summary;
}

async function closeDrained(ctx: Context): Promise<void> {
  try {
    await ctx.deps.store.finishDrained(ctx.deps.dryRun);
  } catch (error) {
    ctx.log.error(`campaign drain: could not close finished campaigns, ${describeError(error)}`);
  }
}

async function drainPeople(ctx: Context, allowance: number, now: () => Date): Promise<void> {
  const { deps, summary } = ctx;
  const clock = deps.clock ?? Date.now;
  const budgetMs = deps.budgetMs ?? DEFAULT_BUDGET_MS;

  for (let i = 0; i < allowance; i += 1) {
    // Checked before every person with a fresh time, so a run that starts at 20:59 stops at 21:00.
    if (clock() - ctx.startedAt > budgetMs) return void (summary.stopped = 'time');
    if (isWhatsAppQuietHours(now())) return void (summary.stopped = 'quiet');

    const person = await deps.store.claimNext(deps.dryRun);
    if (!person) return;
    ctx.claimed += 1;

    const stop = await handle(ctx, person);
    if (stop) return void (summary.stopped = stop);
  }
}

/** Returns why the run must end, or null to carry on. */
async function handle(ctx: Context, person: ClaimedRecipient): Promise<Stop | null> {
  if (ctx.deps.dryRun) return recordTrial(ctx, person);

  let messageId: string;
  try {
    messageId = await ctx.deps.whatsapp.sendTemplate(templateSendInput(person));
  } catch (error) {
    return handleRejection(ctx, person, error);
  }
  // Accepted by Meta. Whatever happens while recording, this person is never sent to again.
  ctx.summary.sent += 1;
  return write(ctx, person, 'sent but not recorded', () => ctx.deps.store.markSent(person, messageId));
}

async function recordTrial(ctx: Context, person: ClaimedRecipient): Promise<Stop | null> {
  const failedWrite = await write(ctx, person, 'trial not recorded', () => ctx.deps.store.markTrial(person));
  if (!failedWrite) ctx.summary.trial += 1;
  return failedWrite;
}

async function handleRejection(ctx: Context, person: ClaimedRecipient, error: unknown): Promise<Stop | null> {
  const { store } = ctx.deps;
  const code = error instanceof WhatsAppSendError ? error.code : null;
  // Meta's code is already in the message (graph.ts), so it is not added again.
  const text = note(describeError(error));
  const kind = failureKind(error);
  const who = maskPhone(person.phone);
  ctx.log.warn(`campaign ${person.campaignId} ${who}: send rejected, ${kind}, ${text}`);

  switch (kind) {
    case 'recipient':
      return recordFailed(ctx, person, text, code);
    case 'opted-out': {
      const failedWrite = await recordFailed(ctx, person, text, code);
      const blockWrite = await write(ctx, person, 'block not recorded', () => ctx.deps.recordBlock(person.phone));
      return failedWrite ?? blockWrite;
    }
    case 'retry-later':
      return (await write(ctx, person, 'not requeued', () => store.requeue(person, text, code))) ?? 'retry-later';
    case 'account': {
      await write(ctx, person, 'not requeued', () => store.requeue(person, text, code));
      await write(ctx, person, 'not paused', () => store.pauseCampaign(person.campaignId, pauseNote(code ?? 0)));
      return 'account';
    }
    case 'unknown': {
      const failedWrite = await write(ctx, person, 'unknown not recorded', () => store.markUnknown(person, text));
      if (!failedWrite) ctx.summary.unknown += 1;
      return 'unknown';
    }
  }
}

async function recordFailed(
  ctx: Context,
  person: ClaimedRecipient,
  text: string,
  code: number | null,
): Promise<Stop | null> {
  const failedWrite = await write(ctx, person, 'failure not recorded', () =>
    ctx.deps.store.markFailed(person, text, code),
  );
  if (!failedWrite) ctx.summary.failed += 1;
  return failedWrite;
}

/**
 * One guarded write. A write that cannot be made is logged and ends the run
 * with 'unknown': the row stays as it is and expireStuck closes it later.
 */
async function write(
  ctx: Context,
  person: ClaimedRecipient,
  what: string,
  action: () => Promise<unknown>,
): Promise<Stop | null> {
  try {
    await action();
    return null;
  } catch (error) {
    ctx.log.error(`campaign ${person.campaignId} ${maskPhone(person.phone)}: ${what}, ${describeError(error)}`);
    return 'unknown';
  }
}
