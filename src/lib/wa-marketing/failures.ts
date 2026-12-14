import { WhatsAppSendError, WhatsAppTokenError } from '@/lib/whatsapp/graph';

/**
 * What a failed send means:
 * - recipient: this person failed, carry on
 * - opted-out: this person failed and joins the do-not-message list, carry on
 * - retry-later: back to the queue, end this minute
 * - account: back to the queue, pause the campaign
 * - unknown: no Meta code (timeout, network); never resent, end this minute
 */
export type FailureKind = 'recipient' | 'opted-out' | 'retry-later' | 'account' | 'unknown';

const RECIPIENT_CODES: ReadonlySet<number> = new Set([130403, 130472, 131021, 131026, 131049, 131066]);
const OPTED_OUT_CODES: ReadonlySet<number> = new Set([131050]);
const RETRY_LATER_CODES: ReadonlySet<number> = new Set([
  1, 2, 4, 190, 80007, 130429, 131000, 131016, 131056, 131057, 133004,
]);
const PAYMENT_CODE = 131042;

/** An unlisted code pauses on purpose: one person is affected, not the whole list. */
export function failureKindOfCode(code: number): Exclude<FailureKind, 'unknown'> {
  if (RECIPIENT_CODES.has(code)) return 'recipient';
  if (OPTED_OUT_CODES.has(code)) return 'opted-out';
  if (RETRY_LATER_CODES.has(code)) return 'retry-later';
  return 'account';
}

export function failureKind(error: unknown): FailureKind {
  // Nothing was left for Meta when the token could not be had.
  if (error instanceof WhatsAppTokenError) return 'retry-later';
  if (error instanceof WhatsAppSendError && error.code !== null) return failureKindOfCode(error.code);
  return 'unknown';
}

export function pauseNote(code: number): string {
  if (code === PAYMENT_CODE) return 'Meta לא קיבלה את התשלום: צריך אמצעי תשלום תקין בחשבון הוואטסאפ.';
  return `Meta עצרה את השליחה (קוד ${code}).`;
}
