import { NextRequest, NextResponse } from 'next/server';
import { postgresCartSequenceRepository } from '@/lib/cart-sequence/repository';
import { describeError } from '@/lib/cart-sequence/redact';
import { runCartSequences } from '@/lib/cart-sequence/run';
import { loadWhatsAppConfig } from '@/lib/whatsapp/config';
import { WhatsAppClient } from '@/lib/whatsapp/client';
import { isOptedOut } from '@/lib/whatsapp/opt-out-store';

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

  try {
    const summary = await runCartSequences({
      repository: postgresCartSequenceRepository,
      isOptedOut,
      whatsapp: new WhatsAppClient({ phoneNumberId: config.phoneNumberId, accessToken: config.accessToken }),
      templates: config.cartTemplates,
      dryRun: config.dryRun,
    });
    return NextResponse.json(summary);
  } catch (error) {
    console.error(`WhatsApp cart sequences cron error: ${describeError(error)}`);
    return NextResponse.json({ error: 'Run failed' }, { status: 500 });
  }
}
