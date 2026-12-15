import { sql } from '@/lib/db';
import { unsubscribeEmailFromClub } from '@/lib/club-unsubscribe';
import type { WhatsAppClient } from './client';
import type { WebhookConfig } from './config';
import { OPT_OUT_CONFIRMATION, type InboundDeps } from './inbound';
import { maskPhone } from './phone';

/**
 * True when the number opted out at or after `since`. An earlier opt-out is
 * kept as it was, also when the person opts out again, so a second refusal
 * during a series asked for after the first one is stopped by the reply itself
 * (it cancels the active series), not by this check.
 */
export async function isOptedOutSince(phone: string, since: Date): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM wa_opt_outs
    WHERE phone = ${phone} AND opted_out_at >= ${since}::timestamptz
    LIMIT 1
  `;
  return rows.length > 0;
}

type OptOutReason = Parameters<InboundDeps['recordOptOut']>[1] | 'whatsapp-settings';

/** True when the number was not on the list before. An earlier opt-out stays as it was. */
async function insertOptOut(phone: string, reason: OptOutReason, rawMessage: string): Promise<boolean> {
  const rows = await sql`
    INSERT INTO wa_opt_outs (phone, reason, raw_message)
    VALUES (${phone}, ${reason}, ${rawMessage})
    ON CONFLICT (phone) DO NOTHING
    RETURNING phone
  `;
  return rows.length > 0;
}

async function stopActiveSequences(phone: string, note: string): Promise<number> {
  const rows = await sql`
    UPDATE wa_cart_sequences
    SET status = 'opted_out', note = ${note}, updated_at = NOW()
    WHERE phone = ${phone} AND status = 'active'
    RETURNING id
  `;
  return rows.length;
}

/** Every email known for a number: from its cart reminders and from each time it joined the list. */
async function emailsForPhone(phone: string): Promise<string[]> {
  const rows = await sql`
    SELECT DISTINCT LOWER(email) AS email FROM (
      SELECT email FROM wa_cart_sequences WHERE phone = ${phone} AND email <> ''
      UNION
      SELECT email FROM wa_subscriber_emails WHERE phone = ${phone} AND email <> ''
    ) AS known_emails
  `;
  return rows.map((row) => String(row.email));
}

/** Meta said the person blocked marketing messages (131050): never message them again. */
export async function recordWhatsappBlock(phone: string): Promise<void> {
  await insertOptOut(phone, 'whatsapp-settings', '');
}

export function postgresInboundDeps(
  config: WebhookConfig,
  client: Pick<WhatsAppClient, 'sendText'>,
): InboundDeps {
  return {
    ownPhoneNumberId: config.phoneNumberId,

    async recordInbound(wamid, phone, messageType) {
      const rows = await sql`
        INSERT INTO wa_inbound_messages (wamid, phone, message_type)
        VALUES (${wamid}, ${phone}, ${messageType})
        ON CONFLICT (wamid) DO NOTHING
        RETURNING wamid
      `;
      return rows.length > 0;
    },

    recordOptOut: insertOptOut,
    cancelSequencesForPhone: (phone) => stopActiveSequences(phone, 'opted out by reply'),
    emailsForPhone,
    unsubscribeEmail: unsubscribeEmailFromClub,

    async forgetInbound(wamid) {
      await sql`DELETE FROM wa_inbound_messages WHERE wamid = ${wamid}`;
    },

    async sendConfirmation(to) {
      if (config.dryRun) {
        console.info(`[whatsapp] DRY RUN opt-out confirmation to ${maskPhone(to)}`);
        return;
      }
      await client.sendText({ to, body: OPT_OUT_CONFIRMATION });
    },
  };
}
