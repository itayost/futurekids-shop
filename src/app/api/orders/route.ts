import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { isAdmin } from '@/lib/admin-auth';
import { convertCartSequencesForOrder, stopCartSequencesForOrder } from '@/lib/cart-sequence/convert';
import { describeError } from '@/lib/cart-sequence/redact';

const STATUSES = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
const MAX_ORDERS_PER_UPDATE = 500;

interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
}

interface CreateOrderRequest {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  address: string;
  items: OrderItem[];
  total: number;
}

export async function GET() {
  try {
    if (!(await isAdmin())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const orders = await sql`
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
      GROUP BY o.id
      ORDER BY o.created_at DESC
    `;

    return NextResponse.json({ orders });
  } catch (error) {
    console.error('Error fetching orders:', error);
    return NextResponse.json(
      { error: 'Failed to fetch orders' },
      { status: 500 }
    );
  }
}

interface StatusUpdate {
  ids: string[];
  status: string;
  // Change only orders that are still in this status.
  from: string | null;
}

function parseStatusUpdate(body: unknown): StatusUpdate | null {
  const { orderId, orderIds, status, from } = (body ?? {}) as Record<string, unknown>;
  const ids = orderIds ?? [orderId];
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_ORDERS_PER_UPDATE) return null;
  if (!ids.every((id): id is string => typeof id === 'string' && id !== '')) return null;
  if (typeof status !== 'string' || !STATUSES.includes(status)) return null;
  if (from !== undefined && (typeof from !== 'string' || !STATUSES.includes(from))) return null;
  return { ids, status, from: from ?? null };
}

// The status change already succeeded; a reminder update failure must not
// report it as failed.
async function updateReminders(ids: string[], status: string): Promise<void> {
  const isPaid = status === 'PAID' || status === 'SHIPPED' || status === 'DELIVERED';
  if (!isPaid && status !== 'CANCELLED') return;

  const update = isPaid ? convertCartSequencesForOrder : stopCartSequencesForOrder;
  const results = await Promise.allSettled(ids.map((id) => update(id)));
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('WhatsApp reminder stop failed (admin status):', describeError(result.reason));
    }
  }
}

// Update the status of one order or of several. The customer is not messaged.
export async function PATCH(request: NextRequest) {
  try {
    if (!(await isAdmin())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const update = parseStatusUpdate(await request.json().catch(() => null));
    if (!update) {
      return NextResponse.json({ error: 'Invalid order ids or status' }, { status: 400 });
    }
    const { ids, status, from } = update;

    // The sent date is set once, kept on delivery, and dropped when the order
    // goes back to a state before shipping. An order that leaves the shipping
    // flow forgets its Chita file too: if it returns, it needs a new one.
    const orders = await sql`
      UPDATE orders
      SET status = ${status},
          shipped_at = CASE
            WHEN ${status === 'SHIPPED'}::boolean THEN COALESCE(shipped_at, NOW())
            WHEN ${status === 'DELIVERED'}::boolean THEN shipped_at
          END,
          exported_at = CASE WHEN ${status !== 'CANCELLED' && status !== 'PENDING'}::boolean THEN exported_at END
      WHERE id = ANY(${ids})
        AND (${from}::text IS NULL OR status = ${from})
      RETURNING id, status, shipped_at
    `;

    if (orders.length === 0) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    await updateReminders(orders.map((order) => String(order.id)), status);

    return NextResponse.json({ success: true, orders });
  } catch (error) {
    console.error('Error updating order:', error);
    return NextResponse.json(
      { error: 'Failed to update order' },
      { status: 500 }
    );
  }
}

// Delete order
export async function DELETE(request: NextRequest) {
  try {
    if (!(await isAdmin())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const orderId = searchParams.get('id');

    if (!orderId) {
      return NextResponse.json(
        { error: 'Missing order ID' },
        { status: 400 }
      );
    }

    // Delete order items first (foreign key constraint)
    await sql`DELETE FROM order_items WHERE order_id = ${orderId}`;

    // Delete the order
    const result = await sql`
      DELETE FROM orders WHERE id = ${orderId}
      RETURNING id
    `;

    if (result.length === 0) {
      return NextResponse.json(
        { error: 'Order not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting order:', error);
    return NextResponse.json(
      { error: 'Failed to delete order' },
      { status: 500 }
    );
  }
}

// Customers order through /api/checkout, which prices the cart on the server.
// This route stores the total it is sent, so it is admin-only.
export async function POST(request: NextRequest) {
  try {
    if (!(await isAdmin())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body: CreateOrderRequest = await request.json();

    // Validate required fields
    if (!body.firstName || !body.lastName || !body.email || !body.phone || !body.city || !body.address) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    if (!body.items || body.items.length === 0) {
      return NextResponse.json(
        { error: 'Order must contain at least one item' },
        { status: 400 }
      );
    }

    // Create order
    const orderResult = await sql`
      INSERT INTO orders (email, first_name, last_name, phone, address, city, total)
      VALUES (${body.email}, ${body.firstName}, ${body.lastName}, ${body.phone}, ${body.address}, ${body.city}, ${body.total})
      RETURNING id, created_at
    `;

    const order = orderResult[0];

    // Create order items
    for (const item of body.items) {
      await sql`
        INSERT INTO order_items (order_id, product_id, product_name, quantity, price)
        VALUES (${order.id}, ${item.productId}, ${item.name}, ${item.quantity}, ${item.price})
      `;
    }

    return NextResponse.json({
      success: true,
      orderId: order.id,
      createdAt: order.created_at,
    });
  } catch (error) {
    console.error('Error creating order:', error);
    return NextResponse.json(
      { error: 'Failed to create order' },
      { status: 500 }
    );
  }
}
