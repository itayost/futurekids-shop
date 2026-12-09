import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { confirmOrderPayment } from '@/lib/payment-confirmation';
import { onOrderPaid } from '@/lib/order-paid';
import { clientIp, rateLimitAllows } from '@/lib/rate-limit';

// IPN (Instant Payment Notification): iCount calls this server to server after
// a paypage sale. The request is unsigned, so nothing in it is taken as proof
// of payment: it only says which of the buyer's pending orders to check, and
// each one turns PAID only if iCount itself shows its receipt (see
// payment-confirmation). It never marks an order failed.

const IPN_LIMIT = { limit: 60, windowSeconds: 10 * 60 };
const MAX_ORDERS_CHECKED = 3;

async function readPayload(request: NextRequest): Promise<Record<string, string>> {
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const body: unknown = await request.json();
    return body && typeof body === 'object' ? (body as Record<string, string>) : {};
  }
  const form = await request.formData();
  return Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
}

// The order whose checkout stored this sale id first, then the buyer's recent
// pending orders, newest first.
async function candidateOrderIds(email: string, saleUniqid: string): Promise<string[]> {
  const bySale = saleUniqid
    ? await sql`SELECT id FROM orders WHERE icount_doc_id = ${saleUniqid} AND status = 'PENDING'`
    : [];
  const byEmail = email
    ? await sql`
        SELECT id FROM orders
        WHERE LOWER(email) = LOWER(${email})
          AND status = 'PENDING'
          AND created_at > NOW() - interval '3 days'
        ORDER BY created_at DESC
        LIMIT ${MAX_ORDERS_CHECKED}
      `
    : [];
  const ids = [...bySale, ...byEmail].map((row) => String(row.id));
  return [...new Set(ids)].slice(0, MAX_ORDERS_CHECKED);
}

export async function POST(request: NextRequest) {
  try {
    const allowed = await rateLimitAllows({ scope: 'payment-ipn', ip: clientIp(request), ...IPN_LIMIT });
    if (!allowed) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    }

    const payload = await readPayload(request);
    const email = String(payload.customer_email || payload.client_email || payload.email || '').trim();
    const saleUniqid = String(payload.sale_uniqid || payload.uniqid || '').trim();
    // The receipt reference only, never the buyer's details.
    const ref = `${payload.doctype ?? '?'}:${payload.docnum ?? '?'}`;

    if (!email && !saleUniqid) {
      console.error(`IPN ${ref}: no buyer email or sale id`);
      return NextResponse.json({ error: 'Missing buyer email or sale id' }, { status: 400 });
    }

    const orderIds = await candidateOrderIds(email, saleUniqid);
    for (const orderId of orderIds) {
      const confirmation = await confirmOrderPayment(orderId);
      if (confirmation.kind === 'confirmed') {
        onOrderPaid(orderId, 'ipn');
        console.log(`IPN ${ref}: order ${orderId} confirmed with ${confirmation.receipt}`);
        return NextResponse.json({ success: true, confirmed: true });
      }
    }

    console.log(`IPN ${ref}: no pending order confirmed (${orderIds.length} checked)`);
    // iCount expects a 200 OK response.
    return NextResponse.json({ success: true, confirmed: false });
  } catch (error) {
    console.error('IPN processing error:', error);
    return NextResponse.json({ error: 'IPN processing failed' }, { status: 500 });
  }
}

// Also handle GET for IPN verification/testing
export async function GET() {
  return NextResponse.json({
    message: 'IPN endpoint active',
    timestamp: new Date().toISOString(),
  });
}
