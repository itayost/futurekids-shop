import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { getPickupPoints } from '@/lib/pickup-points';
import { buildChitaCsv, exportableOrders } from '@/lib/shipping-export';
import type { ExportOrder } from '@/lib/shipping-export';
import type { PickupPoint } from '@/types';

interface ExportRequest {
  type: 'delivery' | 'pickup-point';
  // The same file once more, instead of the orders that were never in one.
  again: boolean;
  includePreorders: boolean;
}

function parseExportRequest(body: unknown): ExportRequest | null {
  const { type, again, preorders } = (body ?? {}) as Record<string, unknown>;
  if (type !== 'delivery' && type !== 'pickup-point') return null;
  // A file that already held pre-orders must come out whole the second time.
  return { type, again: again === true, includePreorders: preorders === true || again === true };
}

// A POST, because it records which orders the file holds: an order that comes
// in after the download is then neither marked as sent nor exported twice.
export async function POST(request: NextRequest) {
  if (!(await isAdmin())) return unauthorized();

  const asked = parseExportRequest(await request.json().catch(() => null));
  if (!asked) {
    return NextResponse.json({ error: 'Invalid type' }, { status: 400 });
  }
  const { type, again, includePreorders } = asked;

  try {
    // Only PAID orders need shipping labels created.
    const rows = await sql`
      SELECT o.id, o.first_name, o.last_name, o.phone, o.address, o.city,
             o.street, o.house_number, o.apartment,
             o.shipping_method, o.pickup_point_code, o.pickup_point_name,
             COALESCE(
               json_agg(json_build_object(
                 'productId', oi.product_id,
                 'productName', oi.product_name,
                 'quantity', oi.quantity,
                 'price', oi.price
               )) FILTER (WHERE oi.id IS NOT NULL),
               '[]'::json
             ) AS items
      FROM orders o
      LEFT JOIN order_items oi ON o.id = oi.order_id
      WHERE o.shipping_method = ${type} AND o.status = 'PAID'
        AND (o.exported_at IS NOT NULL) = ${again}::boolean
      GROUP BY o.id
      ORDER BY o.created_at ASC
    `;

    const orders = exportableOrders(rows as unknown as ExportOrder[], { includePreorders });
    if (orders.length === 0) {
      return NextResponse.json({ error: 'No orders to export' }, { status: 409 });
    }

    // For pickup orders, resolve each point's address by its Chita code.
    let pointsByCode = new Map<string, PickupPoint>();
    if (type === 'pickup-point') {
      try {
        const points = await getPickupPoints();
        pointsByCode = new Map(points.map((p) => [p.code, p]));
      } catch (error) {
        console.error('Failed to fetch pickup points for export:', error);
      }
    }

    const csv = buildChitaCsv(orders, type, pointsByCode, { includePreorders });

    // Before the file is handed over: a file nobody recorded could be
    // uploaded to Chita twice.
    await sql`UPDATE orders SET exported_at = NOW() WHERE id = ANY(${orders.map((order) => order.id)}) AND status = 'PAID'`;

    const label = type === 'delivery' ? 'home' : 'pickup';
    const date = new Date().toISOString().slice(0, 10);

    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="chita-${label}-${date}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Shipping export error:', error);
    return NextResponse.json({ error: 'Failed to export' }, { status: 500 });
  }
}
