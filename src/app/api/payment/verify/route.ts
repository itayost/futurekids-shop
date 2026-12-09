import { NextRequest, NextResponse } from 'next/server';
import { confirmOrderPayment } from '@/lib/payment-confirmation';
import { onOrderPaid } from '@/lib/order-paid';
import { loadOrderSummary } from '@/lib/order-summary';
import { clientIp, rateLimitAllows } from '@/lib/rate-limit';

// Called from the success page after the iCount redirect. The order turns PAID
// only if iCount shows a receipt for it (see payment-confirmation); the order
// id from the browser just says which order to check.

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The success page retries a few times while the receipt is on its way; this
// leaves room for that and for a buyer reloading the page, while stopping a
// script from hammering iCount through us.
const VERIFY_LIMIT = { limit: 30, windowSeconds: 10 * 60 };

export async function POST(request: NextRequest) {
  try {
    const { orderId } = await request.json();

    if (typeof orderId !== 'string' || !UUID_PATTERN.test(orderId)) {
      return NextResponse.json({ error: 'Missing orderId' }, { status: 400 });
    }

    const allowed = await rateLimitAllows({ scope: 'payment-verify', ip: clientIp(request), ...VERIFY_LIMIT });
    if (!allowed) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    }

    const confirmation = await confirmOrderPayment(orderId);

    switch (confirmation.kind) {
      case 'confirmed':
        onOrderPaid(orderId, 'verify');
        return NextResponse.json({
          success: true,
          orderId,
          status: 'PAID',
          // For the browser's GA4 purchase event; carries no personal details.
          order: await loadOrderSummary(orderId),
        });
      case 'already_paid':
        return NextResponse.json({
          success: true,
          alreadyPaid: true,
          orderId,
          order: await loadOrderSummary(orderId),
        });
      case 'unconfirmed':
        // No receipt yet: the page tries again, then tells the buyer we are checking.
        return NextResponse.json({ success: false, pending: true }, { status: 202 });
      case 'not_found':
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      case 'not_pending':
        return NextResponse.json({ error: 'Could not update order status' }, { status: 400 });
    }
  } catch (error) {
    console.error('Payment verification error:', error);
    return NextResponse.json(
      { success: false, pending: true, error: 'Failed to verify payment' },
      { status: 503 }
    );
  }
}
