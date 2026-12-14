import { sql } from '@/lib/db';

export interface TestSendMessage {
  templateName: string;
  usesName: boolean;
  imageUrl: string | null;
  approved: boolean;
}

/** What a test send needs of one message; null when there is no such message. */
export async function loadTestSendMessage(id: number): Promise<TestSendMessage | null> {
  const rows = await sql`SELECT name, uses_name, image_url, status FROM wa_templates WHERE id = ${id}`;
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    templateName: row.name as string,
    usesName: row.uses_name as boolean,
    imageUrl: (row.image_url as string | null) ?? null,
    approved: row.status === 'approved',
  };
}

/**
 * The first name of a number that is on the list and has not opted out, in one
 * query; null for a number that is not on the list and for one that left it.
 */
export async function findListedFirstName(phone: string): Promise<string | null> {
  const rows = await sql`
    SELECT s.first_name FROM wa_subscribers s
    WHERE s.phone = ${phone}
      AND NOT EXISTS (SELECT 1 FROM wa_opt_outs o WHERE o.phone = s.phone)`;
  return rows.length === 0 ? null : (rows[0].first_name as string);
}
