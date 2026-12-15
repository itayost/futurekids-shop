import { describeError } from '@/lib/cart-sequence/redact';
import { wamidRef } from './log-ref';
import { normalizeIsraeliMobile, maskPhone } from './phone';
import { isOptOutMessage } from './opt-out-text';
import type { InboundMessage } from './meta-payload';

// Marketing only: support replies still come from this number. Joining the
// WhatsApp list again through the club popup clears the opt-out.
export const OPT_OUT_CONFIRMATION =
  'הסרנו אותך מהרשימה. לא יישלחו אליך יותר הודעות שיווקיות מ-KidCode, לא בוואטסאפ ולא במייל.';

export type InboundOutcome =
  | 'other-number'
  | 'duplicate'
  | 'unparseable-phone'
  | 'opted-out'
  | 'recorded';

type Logger = Pick<Console, 'info' | 'warn' | 'error'>;

export interface InboundDeps {
  ownPhoneNumberId: string;
  /** True when the wamid is new. The exactly-once gate. */
  recordInbound(wamid: string, phone: string, messageType: string): Promise<boolean>;
  /** True when the phone was not opted out before. */
  recordOptOut(phone: string, reason: 'reply' | 'button', rawMessage: string): Promise<boolean>;
  cancelSequencesForPhone(phone: string): Promise<number>;
  emailsForPhone(phone: string): Promise<string[]>;
  unsubscribeEmail(email: string): Promise<void>;
  /** Removes the gate row so a redelivery of the same wamid is handled again. */
  forgetInbound(wamid: string): Promise<void>;
  sendConfirmation(to: string): Promise<void>;
  logger?: Logger;
}

const BUTTON_MESSAGE_TYPES = new Set(['button', 'interactive']);

/** Runs one follow-up step; a failure is logged and never undoes the opt-out. */
async function attempt(
  log: Logger,
  wamid: string,
  maskedPhone: string,
  step: string,
  action: () => Promise<unknown>,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    log.error(`inbound ${wamidRef(wamid)} (${maskedPhone}): opt-out kept, ${step} failed, ${describeError(error)}`);
  }
}

async function unsubscribeEmails(deps: InboundDeps, phone: string, log: Logger, wamid: string, masked: string) {
  let emails: string[] = [];
  await attempt(log, wamid, masked, 'email lookup', async () => {
    emails = await deps.emailsForPhone(phone);
  });
  for (const email of emails) {
    await attempt(log, wamid, masked, 'email unsubscribe', () => deps.unsubscribeEmail(email));
  }
}

/**
 * The opt-out write failed after the gate row was stored. Remove the row so
 * Meta's redelivery is not dropped as a duplicate; if that fails too, say so.
 */
async function releaseGate(deps: InboundDeps, log: Logger, wamid: string, masked: string) {
  try {
    await deps.forgetInbound(wamid);
  } catch (error) {
    log.error(
      `inbound ${wamidRef(wamid)} (${masked}): opt-out write failed and the gate row could not be removed, ` +
        `the opt-out may be lost and needs a manual redo, ${describeError(error)}`,
    );
  }
}

/**
 * Meta delivers at least once, so recordInbound is the gate: everything after
 * it runs once per message. The opt-out is written before anything else that
 * can fail, and nothing after it can undo it. Message text, message ids and
 * full phones are never logged: a message id appears only as its wamidRef.
 */
export async function handleInboundMessage(
  message: InboundMessage,
  deps: InboundDeps,
): Promise<InboundOutcome> {
  if (message.phoneNumberId !== deps.ownPhoneNumberId) return 'other-number';

  const log = deps.logger ?? console;
  const parsed = normalizeIsraeliMobile(message.from);
  const storedPhone = parsed.ok ? parsed.e164 : message.from;

  const isNewMessage = await deps.recordInbound(message.wamid, storedPhone, message.messageType);
  if (!isNewMessage) return 'duplicate';

  if (!parsed.ok) {
    log.warn(`inbound ${wamidRef(message.wamid)}: stored but not actioned, ${parsed.reason}`);
    return 'unparseable-phone';
  }

  if (!isOptOutMessage(message.text)) return 'recorded';

  const phone = parsed.e164;
  const masked = maskPhone(phone);
  const reason = BUTTON_MESSAGE_TYPES.has(message.messageType) ? 'button' : 'reply';

  let isNewOptOut: boolean;
  try {
    isNewOptOut = await deps.recordOptOut(phone, reason, message.text);
  } catch (error) {
    await releaseGate(deps, log, message.wamid, masked);
    throw error;
  }

  let cancelled = 0;
  await attempt(log, message.wamid, masked, 'sequence cancel', async () => {
    cancelled = await deps.cancelSequencesForPhone(phone);
  });
  await unsubscribeEmails(deps, phone, log, message.wamid, masked);
  // A repeated opt-out is confirmed only when it stopped something: reminders
  // that were asked for again at checkout after the first one.
  if (isNewOptOut || cancelled > 0) {
    await attempt(log, message.wamid, masked, 'confirmation', () => deps.sendConfirmation(phone));
  }

  return 'opted-out';
}
