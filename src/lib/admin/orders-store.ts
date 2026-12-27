import { sql } from '@/lib/db';
import type { AdminOrder, OlderCounts } from './orders';

const RECENT_DAYS = 30;

/**
 * What the owner still has to deal with, whatever its age, and everything that
 * was ordered or sent lately. GREATEST skips a missing sent date.
 */
const isRecent = () => sql`(
  o.status IN ('PENDING', 'PAID')
  OR GREATEST(o.created_at, o.shipped_at) >= now() - ${RECENT_DAYS}::int * interval '1 day')`;

async function readOrders(where: ReturnType<typeof isRecent>): Promise<AdminOrder[]> {
  const rows = await sql`
    SELECT
      o.id,
      o.email,
      o.first_name,
      o.last_name,
      o.phone,
      o.address,
      o.city,
      o.status,
      o.total,
      o.created_at,
      o.paid_at,
      o.shipped_at,
      o.exported_at,
      o.shipping_method,
      o.shipping_cost,
      o.pickup_point_code,
      o.pickup_point_name,
      o.bundle_discount,
      o.bundle_name,
      o.coupon_code,
      o.coupon_discount,
      COALESCE(
        json_agg(
          json_build_object(
            'id', oi.id,
            'productId', oi.product_id,
            'productName', oi.product_name,
            'quantity', oi.quantity,
            'price', oi.price
          )
        ) FILTER (WHERE oi.id IS NOT NULL),
        '[]'
      ) as items
    FROM orders o
    LEFT JOIN order_items oi ON o.id = oi.order_id
    WHERE ${where}
    GROUP BY o.id
    ORDER BY o.created_at DESC
  `;
  return rows as AdminOrder[];
}

export const recentOrders = () => readOrders(isRecent());
export const olderOrders = () => readOrders(sql`${isRecent()} IS NOT TRUE`);

/**
 * How many orders recentOrders leaves out, for the numbers on the filters, and
 * a short mark of what they look like, so a screen that holds them knows when
 * to read them again. It covers what the admin can change in an order.
 */
export async function countOlderOrders(): Promise<OlderCounts> {
  const rows = await sql`
    SELECT count(*)::int AS "all", count(*) FILTER (WHERE o.status IN ('SHIPPED', 'DELIVERED'))::int AS sent,
      md5(COALESCE(string_agg(concat_ws('|', o.id, o.status, o.shipped_at, o.exported_at), ',' ORDER BY o.id), '')) AS version
    FROM orders o WHERE ${isRecent()} IS NOT TRUE`;
  return { all: Number(rows[0].all), sent: Number(rows[0].sent), version: String(rows[0].version) };
}
