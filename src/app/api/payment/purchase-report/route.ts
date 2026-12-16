import { NextRequest, NextResponse } from 'next/server';
import { claimPurchaseReport } from '@/lib/purchase-report';
import { clientIp, rateLimitAllows } from '@/lib/rate-limit';

// The success page asks here before it pushes the GA4 purchase. A buyer can
// land on the success page in two browsers (a payment app opens the second);
// only the first to ask gets { report: true }.

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A buyer asks once per browser; this only stops a script.
const REPORT_LIMIT = { limit: 30, windowSeconds: 10 * 60 };

export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null);
  const orderId = typeof body === 'object' && body !== null ? (body as { orderId?: unknown }).orderId : undefined;
  if (typeof orderId !== 'string' || !UUID_PATTERN.test(orderId)) {
    return NextResponse.json({ error: 'Missing orderId' }, { status: 400 });
  }

  const allowed = await rateLimitAllows({ scope: 'purchase-report', ip: clientIp(request), ...REPORT_LIMIT });
  if (!allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  try {
    return NextResponse.json({ report: await claimPurchaseReport(orderId) });
  } catch (error) {
    console.error('Purchase report claim failed:', error);
    return NextResponse.json({ error: 'Could not check the purchase report' }, { status: 503 });
  }
}
