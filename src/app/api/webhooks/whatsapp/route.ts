import { NextRequest } from 'next/server';
import { describeError } from '@/lib/cart-sequence/redact';
import { WhatsAppClient } from '@/lib/whatsapp/client';
import { loadVerifyToken, loadWebhookConfig } from '@/lib/whatsapp/config';
import { handleInboundMessage } from '@/lib/whatsapp/inbound';
import { wamidRef } from '@/lib/whatsapp/log-ref';
import { handleFailedDelivery } from '@/lib/wa-marketing/failed-delivery';
import { parseFailedDeliveries, parseMetaWebhook } from '@/lib/whatsapp/meta-payload';
import { postgresInboundDeps } from '@/lib/whatsapp/opt-out-store';
import { verifyMetaSignature } from '@/lib/whatsapp/signature';
import { accessTokenFor } from '@/lib/whatsapp/token';

// Meta's webhook: GET answers the subscription handshake and needs only the
// verify token, because the nexora hub runs it while connecting the number.
// POST delivers customer replies and needs no templates. Once the signature
// is good the answer is 200, except when a message handler throws (an opt-out
// write failed): then every message is still tried and the answer is 500, so
// Meta redelivers. Handled messages hit the duplicate gate on redelivery; the
// failed one had its gate row removed and is retried. Meta's failed-delivery
// reports are handled after the messages, each in its own try, and a failure
// to save one also answers 500.

const notConfigured = () => new Response('WhatsApp is not configured', { status: 503 });

export async function GET(request: NextRequest): Promise<Response> {
  const verifyToken = loadVerifyToken();
  if (!verifyToken) return notConfigured();

  const params = new URL(request.url).searchParams;
  const challenge = params.get('hub.challenge');
  if (
    params.get('hub.mode') === 'subscribe' &&
    params.get('hub.verify_token') === verifyToken &&
    challenge !== null
  ) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(request: NextRequest): Promise<Response> {
  const config = loadWebhookConfig();
  if (!config) return notConfigured();

  const raw = await request.text();
  if (!verifyMetaSignature(raw, request.headers.get('x-hub-signature-256'), config.appSecret)) {
    return new Response('Forbidden', { status: 403 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    console.warn('[whatsapp] webhook body is not JSON, ignored');
    return Response.json({ ok: true });
  }

  const client = new WhatsAppClient({
    phoneNumberId: config.phoneNumberId,
    accessToken: accessTokenFor(config.token, config.phoneNumberId),
  });
  const deps = postgresInboundDeps(config, client);

  let hadFailure = false;
  for (const message of parseMetaWebhook(body)) {
    try {
      await handleInboundMessage(message, deps);
    } catch (error) {
      hadFailure = true;
      console.error(`[whatsapp] inbound ${wamidRef(message.wamid)} failed: ${describeError(error)}`);
    }
  }

  // Removal requests come first: they matter more than any delivery report.
  for (const failure of parseFailedDeliveries(body)) {
    try {
      await handleFailedDelivery(failure, config.phoneNumberId);
    } catch (error) {
      hadFailure = true;
      console.error(`[whatsapp] failed delivery ${wamidRef(failure.wamid)} not saved: ${describeError(error)}`);
    }
  }

  if (hadFailure) return new Response('Retry', { status: 500 });
  return Response.json({ ok: true });
}
