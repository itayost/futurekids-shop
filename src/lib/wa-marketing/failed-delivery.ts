import { wamidRef } from '@/lib/whatsapp/log-ref';
import type { FailedDelivery } from '@/lib/whatsapp/meta-payload';
import { recordWhatsappBlock } from '@/lib/whatsapp/opt-out-store';
import { maskPhone } from '@/lib/whatsapp/phone';
import { failSentMessage, findSentMessage, pauseAndRequeueSent, type UndeliveredPerson } from './campaigns';
import { failureKindOfCode, pauseNote } from './failures';

/**
 * Acts on Meta's report that a campaign message was not delivered.
 *
 * An account problem is nobody's own failure: the campaign pauses and the person
 * goes back in the queue, so "המשך" reaches everyone. Any other code, or none,
 * marks the person failed.
 *
 * Order matters, because a thrown error makes the webhook answer 500 and Meta
 * send the report again: the side effects come first (blocking and pausing are
 * safe to repeat) and the person's row LAST. Once the row is no longer `sent`, a
 * second delivery of the report does nothing.
 *
 * A report that matches no campaign message in status sent (a test send, a cart
 * reminder, one already handled) changes nothing and leaves one line in the log.
 * A report for another number is not ours and leaves none.
 */
export async function handleFailedDelivery(failure: FailedDelivery, ownPhoneNumberId: string): Promise<void> {
  if (failure.phoneNumberId !== ownPhoneNumberId) return;

  const person = await saveFailure(failure);
  const details = `code ${failure.code ?? 'none'} ref ${wamidRef(failure.wamid)}`;
  if (!person) {
    console.warn(`[whatsapp] failed delivery matches no sent campaign message: ${details}`);
    return;
  }
  console.info(
    `[whatsapp] delivery failed: ${maskPhone(person.phone)} campaign ${person.campaignId} now ${person.status}, ${details}`,
  );
}

/** Null when no campaign message in status sent has this id. */
async function saveFailure({ wamid, code }: FailedDelivery): Promise<UndeliveredPerson | null> {
  const found = await findSentMessage(wamid);
  if (!found) return null;

  const kind = code === null ? null : failureKindOfCode(code);
  if (code !== null && kind === 'account') return pauseAndRequeueSent(wamid, code, pauseNote(code));
  // The number of our own row, never one from the report.
  if (kind === 'opted-out') await recordWhatsappBlock(found.phone);
  return failSentMessage(wamid, code);
}
