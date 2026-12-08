import { NextRequest } from 'next/server';
import { describeError } from '@/lib/cart-sequence/redact';
import { WhatsAppClient } from '@/lib/whatsapp/client';
import { loadWhatsAppConfig } from '@/lib/whatsapp/config';
import { handleInboundMessage } from '@/lib/whatsapp/inbound';
import { wamidRef } from '@/lib/whatsapp/log-ref';
import { parseMetaWebhook } from '@/lib/whatsapp/meta-payload';
import { postgresInboundDeps } from '@/lib/whatsapp/opt-out-store';
import { verifyMetaSignature } from '@/lib/whatsapp/signature';

// Meta's webhook: GET answers the subscription handshake, POST delivers
// customer replies. Once the signature is good the answer is 200, except when
// a message handler throws (an opt-out write failed): then every message is
// still tried and the answer is 500, so Meta redelivers. Handled messages hit
// the duplicate gate on redelivery; the failed one had its gate row removed
// and is retried.

const notConfigured = () => new Response('WhatsApp is not configured', { status: 503 });

export async function GET(request: NextRequest): Promise<Response> {
  const config = loadWhatsAppConfig();
  if (!config) return notConfigured();

  const params = new URL(request.url).searchParams;
  const challenge = params.get('hub.challenge');
  if (
    params.get('hub.mode') === 'subscribe' &&
    params.get('hub.verify_token') === config.verifyToken &&
    challenge !== null
  ) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(request: NextRequest): Promise<Response> {
  const config = loadWhatsAppConfig();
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
    accessToken: config.accessToken,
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

  if (hadFailure) return new Response('Retry', { status: 500 });
  return Response.json({ ok: true });
}
