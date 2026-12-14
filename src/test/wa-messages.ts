import { sql } from '@/lib/db';
import type { MessageStatus } from '@/lib/wa-marketing/types';

/** Puts a message in a state Meta would have put it in. For tests that mock `@/lib/db`. */
export async function setMessageStatus(id: number, status: MessageStatus, note: string): Promise<void> {
  await sql`UPDATE wa_templates SET status = ${status}, status_note = ${note}, updated_at = now() WHERE id = ${id}`;
}
