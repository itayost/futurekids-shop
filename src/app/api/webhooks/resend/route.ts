import type { NextRequest } from 'next/server';
import { describeError } from '@/lib/cart-sequence/redact';
import { handleResendEvent } from '@/lib/email-campaigns/events';
import { verifyWebhookSignature } from '@/lib/email-campaigns/webhook-signature';

// Resend's delivery events (Svix signed). The raw body is read before parsing,
// because the signature covers the exact bytes. A failed save answers 500 so
// Resend retries; every write is idempotent. No address is ever logged.

let warnedUnset = false;

export async function POST(request: NextRequest): Promise<Response> {
  const raw = await request.text();
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    if (!warnedUnset) {
      warnedUnset = true;
      console.error('[resend-webhook] RESEND_WEBHOOK_SECRET is not set');
    }
    return new Response('Resend webhook is not configured', { status: 503 });
  }

  const id = request.headers.get('svix-id');
  const timestamp = request.headers.get('svix-timestamp');
  const signatures = request.headers.get('svix-signature');
  if (!id || !timestamp || !signatures) return new Response('Unauthorized', { status: 401 });
  if (!verifyWebhookSignature({ secret, id, timestamp, signatures, body: raw, now: new Date() })) {
    return new Response('Unauthorized', { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response('Bad request', { status: 400 });
  }

  try {
    await handleResendEvent(event);
  } catch (error) {
    console.error(`[resend-webhook] event not saved: ${describeError(error)}`);
    return new Response('Not saved', { status: 500 });
  }
  return Response.json({ ok: true });
}
