import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { loadWebhookConfig } from '@/lib/whatsapp/config';
import { fetchAccountStatus } from '@/lib/whatsapp/account-status';
import { GraphClient } from '@/lib/whatsapp/graph';
import { HubTokenError, accessTokenFor } from '@/lib/whatsapp/token';
import type { ConnectionPayload } from '@/lib/wa-marketing/types';

/** A HubTokenError message holds no key or address, so it is safe to show as is. */
function reasonFor(error: unknown): string {
  if (error instanceof Error && error.cause instanceof HubTokenError) return error.cause.message;
  return describeError(error);
}

// Reads the number's state from Meta. It sends nothing. A failure is an
// answer, not an error: the page shows it, so the status stays 200.
export async function GET() {
  if (!(await isAdmin())) return unauthorized();

  const config = loadWebhookConfig();
  if (!config) return NextResponse.json({ state: 'not-configured' } satisfies ConnectionPayload);

  try {
    const graph = new GraphClient({ accessToken: accessTokenFor(config.token, config.phoneNumberId) });
    const account = await fetchAccountStatus(graph, config.phoneNumberId);
    return NextResponse.json({ state: 'connected', dryRun: config.dryRun, account } satisfies ConnectionPayload);
  } catch (error) {
    const reason = reasonFor(error);
    console.error('Admin WhatsApp connection error:', reason);
    return NextResponse.json({ state: 'error', dryRun: config.dryRun, reason } satisfies ConnectionPayload);
  }
}
