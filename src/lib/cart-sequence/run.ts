import { isWhatsAppQuietHours } from '@/lib/quiet-hours';
import { sanitizeTemplateParameter, WhatsAppSendError, type WhatsAppClient } from '@/lib/whatsapp/client';
import { maskPhone, phoneMatchKeys } from '@/lib/whatsapp/phone';
import { describeError } from './redact';
import { EXPIRY_MS, gapBeforeStep, MAX_ATTEMPTS, RETRY_DELAY_MS } from './steps';
import type { CartSequenceRepository, DueSequence, SequenceStatus } from './store';

type Logger = Pick<Console, 'info' | 'warn' | 'error'>;

const TEMPLATE_LANGUAGE = 'he';
/** Meta rejects an empty text parameter. */
const FALLBACK_FIRST_NAME = 'לקוח/ה';
/**
 * The name typed at checkout goes into a message from the shop's number, so it
 * must read as a name: letters, combining marks, space, apostrophe, Hebrew
 * geresh and gershayim, and hyphen, up to 20 characters. No links, no digits.
 */
const PLAIN_FIRST_NAME = /^[\p{L}\p{M}' ׳״-]{1,20}$/u;
const DRY_RUN_MESSAGE_ID = 'dry-run';
/** Leaves room inside maxDuration = 60 for the response. */
const DEFAULT_BUDGET_MS = 40_000;
const DEFAULT_BATCH_SIZE = 30;
/** Waits past the repository's 10 minute pending window before looking at an unknown step again. */
const IN_FLIGHT_RETRY_MS = 11 * 60_000;

export interface RunSummary {
  quiet: boolean;
  claimed: number;
  sent: number;
  dryRun: number;
  stopped: number;
  failed: number;
  expired: number;
}

export interface RunDeps {
  repository: CartSequenceRepository;
  isOptedOut(phone: string): Promise<boolean>;
  whatsapp: Pick<WhatsAppClient, 'sendTemplate'>;
  /** Step 1 first, contiguous. */
  templates: string[];
  dryRun: boolean;
  now?: () => Date;
  batchSize?: number;
  logger?: Logger;
  /** Test hooks for the time budget. */
  clock?: () => number;
  budgetMs?: number;
}

interface Context {
  deps: RunDeps;
  now: Date;
  log: Logger;
  summary: RunSummary;
}

const emptySummary = (quiet: boolean): RunSummary => ({
  quiet, claimed: 0, sent: 0, dryRun: 0, stopped: 0, failed: 0, expired: 0,
});

/**
 * One tick of the cart reminders. Quiet hours hold every send: due rows stay
 * due, and the first tick after quiet sends each sequence's current step only.
 */
export async function runCartSequences(deps: RunDeps): Promise<RunSummary> {
  const log = deps.logger ?? console;
  const now = (deps.now ?? (() => new Date()))();
  if (isWhatsAppQuietHours(now)) {
    log.info('cart sequences: quiet hours, nothing claimed');
    return emptySummary(true);
  }

  const clock = deps.clock ?? Date.now;
  const startedAt = clock();
  const budgetMs = deps.budgetMs ?? DEFAULT_BUDGET_MS;
  const due = await deps.repository.claimDue(deps.batchSize ?? DEFAULT_BATCH_SIZE, now);
  const ctx: Context = { deps, now, log, summary: { ...emptySummary(false), claimed: due.length } };

  let released = 0;
  for (const sequence of due) {
    if (clock() - startedAt > budgetMs) {
      await releaseQuietly(deps.repository, sequence.id);
      released += 1;
      continue;
    }
    await processGuarded(ctx, sequence);
  }

  log.info(`cart sequences: ${JSON.stringify(ctx.summary)} released=${released}`);
  return ctx.summary;
}

async function processGuarded(ctx: Context, sequence: DueSequence): Promise<void> {
  try {
    await processSequence(ctx, sequence);
  } catch (error) {
    ctx.summary.failed += 1;
    ctx.log.error(`sequence ${sequence.id}: ${describeError(error)}`);
    await releaseQuietly(ctx.deps.repository, sequence.id);
  }
}

async function releaseQuietly(repository: CartSequenceRepository, id: number): Promise<void> {
  try {
    await repository.release(id);
  } catch {
    // The claim goes stale on its own after ten minutes.
  }
}

async function processSequence(ctx: Context, sequence: DueSequence): Promise<void> {
  const { deps, now } = ctx;
  const { id, step } = sequence;

  if (now.getTime() - sequence.createdAt.getTime() > EXPIRY_MS) {
    ctx.summary.expired += 1;
    return deps.repository.finish(id, 'expired', 'expired');
  }
  // Independent reads, so they run together; the order below still decides the reason.
  const [paid, optedOut, unsubscribed] = await Promise.all([
    deps.repository.hasPaidOrderSince(sequence.email, phoneMatchKeys(sequence.phone), sequence.createdAt),
    deps.isOptedOut(sequence.phone),
    deps.repository.isEmailUnsubscribed(sequence.email),
  ]);
  if (paid) return stop(ctx, id, 'converted', 'paid order found');
  if (optedOut) return stop(ctx, id, 'opted_out', 'opted out');
  if (unsubscribed) return stop(ctx, id, 'opted_out', 'email unsubscribed');

  const template = deps.templates[step - 1];
  if (!template) return deps.repository.finish(id, 'done', '');

  const claim = await deps.repository.claimStep(id, step);
  if (claim.kind === 'inactive') {
    // A payment or opt-out landed after the batch claim. Its status is theirs.
    ctx.log.info(`sequence ${id}: no longer active, nothing sent`);
    return;
  }
  if (claim.kind === 'done') return afterStep(ctx, sequence);
  if (claim.kind === 'stale') {
    ctx.log.warn(`sequence ${id} step ${step}: earlier attempt's outcome unknown, not resending`);
    return afterStep(ctx, sequence);
  }
  if (claim.kind === 'in-flight') {
    ctx.log.info(`sequence ${id} step ${step}: earlier outcome unknown, retrying later`);
    return deps.repository.retryAt(id, new Date(now.getTime() + IN_FLIGHT_RETRY_MS));
  }

  if (deps.dryRun) {
    await deps.repository.markStepSent(id, step, DRY_RUN_MESSAGE_ID, 'dry_run');
    ctx.summary.dryRun += 1;
    ctx.log.info(`sequence ${id} step ${step}: dry run, would send to ${maskPhone(sequence.phone)}`);
    return afterStep(ctx, sequence);
  }
  return sendStep(ctx, sequence, template, claim.attempts);
}

async function sendStep(ctx: Context, sequence: DueSequence, template: string, attempts: number): Promise<void> {
  const { deps, now } = ctx;
  const { id, step } = sequence;

  let messageId: string;
  try {
    messageId = await deps.whatsapp.sendTemplate({
      to: sequence.phone,
      templateName: template,
      language: TEMPLATE_LANGUAGE,
      bodyParameters: [firstNameParameter(sequence.firstName)],
      urlButtonSuffix: sequence.restoreToken,
    });
  } catch (error) {
    if (!isDefiniteRejection(error)) return unknownOutcome(ctx, sequence, error);
    const note = failureNote(error);
    await deps.repository.markStepFailed(id, step, note);
    ctx.summary.failed += 1;
    ctx.log.error(`sequence ${id} step ${step}: send failed, attempt ${attempts}, ${note}`);
    if (attempts >= MAX_ATTEMPTS) return deps.repository.finish(id, 'failed', note);
    return deps.repository.retryAt(id, new Date(now.getTime() + RETRY_DELAY_MS));
  }

  ctx.summary.sent += 1;
  try {
    await deps.repository.markStepSent(id, step, messageId, 'sent');
  } catch (error) {
    // The message went out. Moving on is what prevents a second one.
    ctx.log.error(`sequence ${id} step ${step}: sent but not recorded, ${describeError(error)}`);
  }
  return afterStep(ctx, sequence);
}

/**
 * Reminders are at most once per step. Only an answer from Meta with an error
 * code proves nothing was sent. A timeout, a transport error or a reply
 * without a code may follow an accepted message, so it is not retried.
 */
function isDefiniteRejection(error: unknown): boolean {
  return error instanceof WhatsAppSendError && error.code !== null;
}

/**
 * The step row is still pending from the claim, and claimStep never retakes a
 * pending row, so it stays pending until the sequence has moved past the step.
 * Marking it failed first would make it claimable again, and a second tick
 * would resend it if moving on then failed. Once the sequence has advanced or
 * finished this step is never claimed again, so failed is safe to record.
 */
async function unknownOutcome(ctx: Context, sequence: DueSequence, error: unknown): Promise<void> {
  const { id, step } = sequence;
  const note = `unknown outcome: ${describeError(error)}`;
  ctx.summary.failed += 1;
  ctx.log.warn(`sequence ${id} step ${step}: ${note}, not retrying`);
  await afterStep(ctx, sequence);
  try {
    await ctx.deps.repository.markStepFailed(id, step, note);
  } catch (markError) {
    ctx.log.error(`sequence ${id} step ${step}: moved on, but not marked failed, ${describeError(markError)}`);
  }
}

async function afterStep(ctx: Context, sequence: DueSequence): Promise<void> {
  const next = sequence.step + 1;
  if (!ctx.deps.templates[next - 1]) return ctx.deps.repository.finish(sequence.id, 'done', '');
  const dueAt = new Date(ctx.now.getTime() + gapBeforeStep(next));
  await ctx.deps.repository.advance(sequence.id, next, dueAt);
}

async function stop(ctx: Context, id: number, status: SequenceStatus, note: string): Promise<void> {
  ctx.summary.stopped += 1;
  await ctx.deps.repository.finish(id, status, note);
}

function firstNameParameter(firstName: string): string {
  const name = sanitizeTemplateParameter(firstName);
  return PLAIN_FIRST_NAME.test(name) ? name : FALLBACK_FIRST_NAME;
}

function failureNote(error: unknown): string {
  const message = describeError(error);
  return error instanceof WhatsAppSendError && error.code !== null ? `code ${error.code}: ${message}` : message;
}
