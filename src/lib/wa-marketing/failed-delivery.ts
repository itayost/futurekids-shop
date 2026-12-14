import { wamidRef } from '@/lib/whatsapp/log-ref';
import type { FailedDelivery } from '@/lib/whatsapp/meta-payload';
import { recordWhatsappBlock } from '@/lib/whatsapp/opt-out-store';
import { maskPhone } from '@/lib/whatsapp/phone';
import { failSentMessage, findSentMessage, pauseCampaign } from './campaigns';
import { failureKindOfCode, pauseNote } from './failures';

/**
 * Acts on Meta's report that a campaign message was not delivered.
 *
 * Order matters, because a thrown error makes the webhook answer 500 and Meta
 * send the report again: find the row, then the side effects (pausing and
 * blocking are safe to repeat), and mark the person failed LAST. Marking first
 * would leave a failed pause lost, since the row is no longer `sent` on the
 * second delivery.
 *
 * A report for another number, or for a message that is no campaign row in
 * status sent (a cart reminder, an already handled report), changes nothing.
 */
export async function handleFailedDelivery(failure: FailedDelivery, ownPhoneNumberId: string): Promise<void> {
  if (failure.phoneNumberId !== ownPhoneNumberId) return;

  const found = await findSentMessage(failure.wamid);
  if (!found) return;

  if (failure.code !== null) {
    const kind = failureKindOfCode(failure.code);
    if (kind === 'account') await pauseCampaign(found.campaignId, pauseNote(failure.code));
    if (kind === 'opted-out') await recordWhatsappBlock(found.phone);
  }

  const failed = await failSentMessage(failure.wamid, failure.code);
  if (!failed) return;

  console.info(
    `[whatsapp] delivery failed: ${maskPhone(failed.phone)} campaign ${failed.campaignId} code ${failure.code ?? 'none'} ref ${wamidRef(failure.wamid)}`,
  );
}
