import { sql } from '@/lib/db';
import { unsubscribeEmailFromClub } from '@/lib/club-unsubscribe';
import type { WhatsAppClient } from './client';
import type { WebhookConfig } from './config';
import { OPT_OUT_CONFIRMATION, type InboundDeps } from './inbound';
import { maskPhone } from './phone';

export async function isOptedOut(phone: string): Promise<boolean> {
  const rows = await sql`SELECT 1 FROM wa_opt_outs WHERE phone = ${phone} LIMIT 1`;
  return rows.length > 0;
}

/** Meta said the person blocked marketing messages (131050): never message them again. */
export async function recordWhatsappBlock(phone: string): Promise<void> {
  await sql`
    INSERT INTO wa_opt_outs (phone, reason, raw_message)
    VALUES (${phone}, 'whatsapp-settings', '')
    ON CONFLICT (phone) DO NOTHING
  `;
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

    async recordOptOut(phone, reason, rawMessage) {
      const rows = await sql`
        INSERT INTO wa_opt_outs (phone, reason, raw_message)
        VALUES (${phone}, ${reason}, ${rawMessage})
        ON CONFLICT (phone) DO NOTHING
        RETURNING phone
      `;
      return rows.length > 0;
    },

    async cancelSequencesForPhone(phone) {
      const rows = await sql`
        UPDATE wa_cart_sequences
        SET status = 'opted_out', note = 'opted out by reply', updated_at = NOW()
        WHERE phone = ${phone} AND status = 'active'
        RETURNING id
      `;
      return rows.length;
    },

    async emailsForPhone(phone) {
      const rows = await sql`
        SELECT DISTINCT LOWER(email) AS email FROM (
          SELECT email FROM wa_cart_sequences WHERE phone = ${phone} AND email <> ''
          UNION
          SELECT email FROM wa_subscriber_emails WHERE phone = ${phone} AND email <> ''
        ) AS known_emails
      `;
      return rows.map((row) => String(row.email));
    },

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
