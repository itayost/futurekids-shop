import { sql } from '@/lib/db';
import type { Address } from '@/lib/admin/people';
import { unsubscribeEmailFromClub } from '@/lib/club-unsubscribe';
import { normalizeIsraeliMobile } from '@/lib/whatsapp/phone';

const LOCAL_DIGITS = 9;

async function optOutPhones(phones: string[]): Promise<void> {
  if (phones.length === 0) return;
  await sql`
    INSERT INTO wa_opt_outs (phone, reason)
    SELECT phone, 'admin' FROM unnest(${phones}::text[]) AS phone
    ON CONFLICT (phone) DO NOTHING
  `;
  await sql`
    UPDATE wa_cart_sequences
    SET status = 'opted_out', note = 'removed by the shop', updated_at = NOW()
    WHERE status = 'active' AND phone = ANY(${phones}::text[])
  `;
}

// Known from an order, a reminder, or any time they joined the WhatsApp list.
async function phonesOfEmail(email: string): Promise<string[]> {
  const rows = await sql`
    SELECT phone FROM orders WHERE LOWER(TRIM(email)) = ${email}
    UNION
    SELECT phone FROM wa_cart_sequences WHERE LOWER(email) = ${email}
    UNION
    SELECT phone FROM wa_subscriber_emails WHERE LOWER(email) = ${email}
  `;
  const mobiles = rows.map((row) => normalizeIsraeliMobile(row.phone as string | null));
  return [...new Set(mobiles.flatMap((mobile) => (mobile.ok ? [mobile.e164] : [])))];
}

// Orders keep a number the way it was typed, so the last digits are compared.
async function emailsOfPhone(phone: string): Promise<string[]> {
  const rows = await sql`
    SELECT LOWER(TRIM(email)) AS email FROM orders
    WHERE RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), ${LOCAL_DIGITS}) = ${phone.slice(-LOCAL_DIGITS)} AND email <> ''
    UNION
    SELECT LOWER(email) FROM wa_cart_sequences WHERE phone = ${phone} AND email <> ''
    UNION
    SELECT LOWER(email) FROM wa_subscriber_emails WHERE phone = ${phone} AND email <> ''
  `;
  return rows.map((row) => row.email as string);
}

/**
 * The owner takes a person off all marketing, or blocks an address that never
 * joined. No message goes out, and order updates are not affected.
 *
 * The numbers come first: the email step also opts out numbers, with the
 * reason of someone who used the email link, and an opt-out that exists is
 * never overwritten. Every step is safe to repeat, so errors go up and the
 * owner simply tries again.
 */
export async function removeFromMarketing({ kind, value }: Address): Promise<void> {
  if (kind === 'email') {
    await optOutPhones(await phonesOfEmail(value));
    await unsubscribeEmailFromClub(value);
    return;
  }
  await optOutPhones([value]);
  for (const email of await emailsOfPhone(value)) await unsubscribeEmailFromClub(email);
}
