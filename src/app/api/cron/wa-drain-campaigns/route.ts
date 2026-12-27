import { NextRequest, NextResponse } from 'next/server';
import { describeError } from '@/lib/cart-sequence/redact';
import { hasWork, workChanged } from '@/lib/cron-work';
import { isWhatsAppQuietHours } from '@/lib/quiet-hours';
import * as campaignStore from '@/lib/wa-marketing/campaigns';
import { drainCampaigns } from '@/lib/wa-marketing/drain';
import { WhatsAppClient } from '@/lib/whatsapp/client';
import { loadMarketingConfig } from '@/lib/whatsapp/config';
import { recordWhatsappBlock } from '@/lib/whatsapp/opt-out-store';
import { accessTokenFor } from '@/lib/whatsapp/token';

// The loop keeps its own 30 second budget inside this window.
export const maxDuration = 60;

// Every-minute Vercel Cron: sends the next few people of each running campaign.
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const config = loadMarketingConfig();
  if (!config) return NextResponse.json({ skipped: 'not-configured' });

  // Outside quiet hours an idle run stops here, before the hub and the database.
  const now = new Date();
  const isQuiet = isWhatsAppQuietHours(now);
  try {
    if (!isQuiet && !(await hasWork('whatsapp-campaigns', now))) return NextResponse.json({ idle: true });
  } catch (error) {
    console.error(`WhatsApp campaign cron: looking for work failed: ${describeError(error)}`);
    return NextResponse.json({ error: 'Run failed' }, { status: 500 });
  }

  // Without a token nobody can be sent to. Stopping here, before anyone is
  // claimed, spends none of their attempts while the hub is down.
  const tokens = accessTokenFor(config.token, config.phoneNumberId);
  if (!config.dryRun) {
    try {
      await tokens.get();
    } catch (error) {
      console.error(`WhatsApp campaign cron: no access token: ${describeError(error)}`);
      return NextResponse.json({ error: 'No access token' }, { status: 503 });
    }
  }

  try {
    const summary = await drainCampaigns({
      store: campaignStore,
      whatsapp: new WhatsAppClient({ phoneNumberId: config.phoneNumberId, accessToken: tokens }),
      recordBlock: recordWhatsappBlock,
      dryRun: config.dryRun,
      sendsPerMinute: config.sendsPerMinute,
      dailyCap: config.dailyCap,
    });
    return NextResponse.json(summary);
  } catch (error) {
    console.error(`WhatsApp campaign cron error: ${describeError(error)}`);
    return NextResponse.json({ error: 'Run failed' }, { status: 500 });
  } finally {
    if (!isQuiet) workChanged('whatsapp-campaigns');
  }
}
