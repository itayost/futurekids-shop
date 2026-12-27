import { NextRequest, NextResponse } from 'next/server';
import { postgresCartSequenceRepository } from '@/lib/cart-sequence/repository';
import { describeError } from '@/lib/cart-sequence/redact';
import { runCartSequences } from '@/lib/cart-sequence/run';
import { hasWork, workChanged } from '@/lib/cron-work';
import { isWhatsAppQuietHours } from '@/lib/quiet-hours';
import { loadWhatsAppConfig } from '@/lib/whatsapp/config';
import { WhatsAppClient } from '@/lib/whatsapp/client';
import { isOptedOutSince } from '@/lib/whatsapp/opt-out-store';
import { accessTokenFor } from '@/lib/whatsapp/token';

// A batch of sequential Meta calls plus per-sequence queries; the run keeps its
// own 40 second budget inside this window.
export const maxDuration = 60;

// Every-minute Vercel Cron: sends the current step of each due cart reminder.
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const config = loadWhatsAppConfig();
  if (!config) return NextResponse.json({ skipped: 'not-configured' });

  // Outside quiet hours an idle run stops here, before the hub and the database.
  const now = new Date();
  const isQuiet = isWhatsAppQuietHours(now);
  try {
    if (!isQuiet && !(await hasWork('cart-sequences', now))) return NextResponse.json({ idle: true });
  } catch (error) {
    console.error(`WhatsApp cart sequences cron: looking for work failed: ${describeError(error)}`);
    return NextResponse.json({ error: 'Run failed' }, { status: 500 });
  }

  // Without a token no reminder can go out. Stopping here, before any is
  // picked up, spends none of their attempts while the hub is down.
  const tokens = accessTokenFor(config.token, config.phoneNumberId);
  if (!config.dryRun) {
    try {
      await tokens.get();
    } catch (error) {
      console.error(`WhatsApp cart sequences cron: no access token: ${describeError(error)}`);
      return NextResponse.json({ error: 'No access token' }, { status: 503 });
    }
  }

  try {
    const summary = await runCartSequences({
      repository: postgresCartSequenceRepository,
      isOptedOutSince,
      whatsapp: new WhatsAppClient({ phoneNumberId: config.phoneNumberId, accessToken: tokens }),
      templates: config.cartTemplates,
      dryRun: config.dryRun,
    });
    return NextResponse.json(summary);
  } catch (error) {
    console.error(`WhatsApp cart sequences cron error: ${describeError(error)}`);
    return NextResponse.json({ error: 'Run failed' }, { status: 500 });
  } finally {
    if (!isQuiet) workChanged('cart-sequences');
  }
}
