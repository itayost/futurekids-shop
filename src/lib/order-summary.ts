import { sql } from '@/lib/db';
import { toOrderSummary, type OrderSummary } from '@/lib/tracking/purchase';

// The paid order as the browser's purchase event reports it. Never throws: a
// missing summary must not fail the payment confirmation.
export async function loadOrderSummary(orderId: string): Promise<OrderSummary | null> {
  try {
    const orders = await sql`
      SELECT id, bundle_discount, coupon_code, coupon_discount, shipping_cost
      FROM orders WHERE id = ${orderId}
    `;
    if (orders.length === 0) return null;

    const items = await sql`
      SELECT product_id, product_name, quantity, price
      FROM order_items WHERE order_id = ${orderId}
    `;
    return toOrderSummary(orders[0], items);
  } catch (err) {
    console.error('Order summary failed:', err);
    return null;
  }
}
