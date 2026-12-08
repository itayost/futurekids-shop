import { randomBytes } from 'node:crypto';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RESTORE_TOKEN_BYTES = 16;

/** Step 1 goes out 15 minutes after the order. */
export const FIRST_STEP_DELAY_MS = 15 * MINUTE;

/**
 * Later steps are spaced from the previous send, not from the order. When quiet
 * hours hold a step until the morning, the next one still waits its full gap, so
 * a customer never gets two reminders back to back.
 */
const GAP_BEFORE_STEP: Record<number, number> = { 2: 45 * MINUTE, 3: 2 * HOUR };

/** A sequence older than this is stale, whatever step it reached. */
export const EXPIRY_MS = 48 * HOUR;

export const RETRY_DELAY_MS = 5 * MINUTE;
export const MAX_ATTEMPTS = 3;

/**
 * A phone that started a sequence this recently does not start another.
 * The repository hard-codes the same interval in SQL; keep them in step.
 */
export const COOLDOWN_HOURS = 24;

/** How long a restore link keeps working. */
export const RESTORE_TTL_MS = 7 * DAY;

export function firstDueAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + FIRST_STEP_DELAY_MS);
}

/** Delay between step N-1 and step N. Only steps 2 and 3 have one. */
export function gapBeforeStep(step: number): number {
  const gap = GAP_BEFORE_STEP[step];
  if (gap === undefined) throw new Error(`no step ${step} in the cart sequence`);
  return gap;
}

export function newRestoreToken(): string {
  return randomBytes(RESTORE_TOKEN_BYTES).toString('base64url');
}
