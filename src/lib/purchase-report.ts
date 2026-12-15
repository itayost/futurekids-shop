import { sql } from '@/lib/db';

// One browser reports each order's GA4 purchase. The first caller for a paid
// order wins; one conditional UPDATE, so two browsers asking at the same moment
// cannot both win. Orders older than a day are never handed out, so revisiting
// an old success page reports nothing.
export async function claimPurchaseReport(orderId: string): Promise<boolean> {
  const rows = await sql`
    UPDATE orders
    SET purchase_reported_at = NOW()
    WHERE id = ${orderId}
      AND status IN ('PAID', 'SHIPPED')
      AND created_at > NOW() - INTERVAL '1 day'
      AND purchase_reported_at IS NULL
    RETURNING id
  `;
  return rows.length > 0;
}
