import { sql } from '@/lib/db';
import { POPUP_CONSENT_TEXT } from '@/lib/whatsapp/consent-text';

export interface SubscriberInput {
  /** E.164, already normalized. */
  phone: string;
  /** Empty when the visitor gave none; an earlier name is then kept. */
  firstName: string;
  /** Lower-cased. */
  email: string;
}

/**
 * Records a popup sign-up for WhatsApp. One statement: joining is a fresh
 * consent, so it also clears an earlier opt-out of the same number, and
 * joining again keeps one row with a renewed consent time. The row holds the
 * latest email, for the admin page; wa_subscriber_emails keeps every one, so
 * that a later refusal reaches them all.
 */
export async function saveSubscriber({ phone, firstName, email }: SubscriberInput): Promise<void> {
  await sql`
    WITH cleared AS (
      DELETE FROM wa_opt_outs WHERE phone = ${phone}
    ),
    paired AS (
      INSERT INTO wa_subscriber_emails (phone, email) VALUES (${phone}, ${email})
      ON CONFLICT DO NOTHING
    )
    INSERT INTO wa_subscribers (phone, first_name, email, source, consent_text)
    VALUES (${phone}, ${firstName}, ${email}, 'popup', ${POPUP_CONSENT_TEXT})
    ON CONFLICT (phone) DO UPDATE
    SET first_name = CASE WHEN EXCLUDED.first_name = '' THEN wa_subscribers.first_name
                          ELSE EXCLUDED.first_name END,
        email = EXCLUDED.email,
        consent_text = EXCLUDED.consent_text,
        consented_at = now(),
        updated_at = now()
  `;
}

/** Everyone a new message would reach. */
export async function countSubscribers(): Promise<number> {
  const rows = await sql`
    SELECT count(*) AS n FROM wa_subscribers s
    WHERE NOT EXISTS (SELECT 1 FROM wa_opt_outs o WHERE o.phone = s.phone)`;
  return Number(rows[0].n);
}
