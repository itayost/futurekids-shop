import { sql } from '@/lib/db';
import { normalizeIsraeliMobile } from '@/lib/whatsapp/phone';

// A paid order ends every active reminder series that belongs to the same
// customer: by order id, by email, or by normalised phone.
export async function convertCartSequencesForOrder(orderId: string): Promise<number> {
  const id = String(orderId);
  const orders = await sql`SELECT email, phone FROM orders WHERE id = ${id}`;
  if (orders.length === 0) return 0;

  const row = orders[0];
  const email = String(row.email ?? '').trim().toLowerCase();
  const parsed = normalizeIsraeliMobile(row.phone);
  const phone = parsed.ok ? parsed.e164 : null;

  const converted = await sql`
    UPDATE wa_cart_sequences
    SET status = 'converted', converted_at = NOW(), note = 'order paid', updated_at = NOW()
    WHERE status = 'active'
      AND (order_id = ${id}
           OR (${email} <> '' AND LOWER(email) = ${email})
           OR (${phone}::text IS NOT NULL AND phone = ${phone}))
    RETURNING id
  `;
  return converted.length;
}

// A cancelled order ends only the series that was started for that order.
export async function stopCartSequencesForOrder(orderId: string): Promise<number> {
  const stopped = await sql`
    UPDATE wa_cart_sequences
    SET status = 'cancelled', note = 'order cancelled by admin', updated_at = NOW()
    WHERE status = 'active' AND order_id = ${String(orderId)}
    RETURNING id
  `;
  return stopped.length;
}
