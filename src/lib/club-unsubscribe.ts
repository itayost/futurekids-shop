import { sql } from '@/lib/db';

/**
 * Suppress an email from club marketing and drop its saved cart. Shared by the
 * email unsubscribe link and the WhatsApp opt-out, so one "remove me" stops both.
 */
export async function unsubscribeEmailFromClub(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();

  await sql`
    INSERT INTO club_members (email, unsubscribed_at)
    VALUES (${normalized}, NOW())
    ON CONFLICT (email) DO UPDATE SET unsubscribed_at = NOW()
  `;
  await sql`DELETE FROM member_carts WHERE email = ${normalized}`;
}
