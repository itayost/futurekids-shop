import { sql } from '@/lib/db';

/**
 * Every number known for an email: from a cart reminder, or from any sign-up to
 * the WhatsApp list, not only the latest. Written once: the numbers that are
 * opted out and the reminders that stop come from the same fragment.
 */
function phonesOfEmail(normalized: string) {
  return sql`
    SELECT phone FROM wa_cart_sequences WHERE LOWER(email) = ${normalized}
    UNION
    SELECT phone FROM wa_subscriber_emails WHERE LOWER(email) = ${normalized}`;
}

/**
 * Suppress an email from club marketing and drop its saved cart. Shared by the
 * email unsubscribe link and the WhatsApp opt-out, so one "remove me" stops
 * email and WhatsApp in both directions: an email unsubscribe also opts out
 * the phones that ordered or joined the WhatsApp list with that email and
 * stops their active sequences.
 *
 * The email suppression runs first so it lands even if a WhatsApp statement
 * fails. Errors propagate so the caller can be retried; every statement is
 * idempotent. A repeat keeps the date of the first removal.
 */
export async function unsubscribeEmailFromClub(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();

  await sql`
    INSERT INTO club_members (email, unsubscribed_at)
    VALUES (${normalized}, NOW())
    ON CONFLICT (email) DO UPDATE SET unsubscribed_at = COALESCE(club_members.unsubscribed_at, NOW())
  `;
  await sql`DELETE FROM member_carts WHERE email = ${normalized}`;

  await sql`
    INSERT INTO wa_opt_outs (phone, reason)
    SELECT phone, 'email-unsubscribe' FROM (${phonesOfEmail(normalized)}) AS known_phones
    ON CONFLICT (phone) DO NOTHING
  `;
  await sql`
    UPDATE wa_cart_sequences
    SET status = 'opted_out', note = 'email unsubscribe', updated_at = NOW()
    WHERE status = 'active' AND phone IN (${phonesOfEmail(normalized)})
  `;
}
