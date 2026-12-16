import { NextRequest, NextResponse } from 'next/server';
import { describeError } from '@/lib/cart-sequence/redact';
import * as campaignStore from '@/lib/email-campaigns/campaigns';
import { loadEmailCampaignConfig } from '@/lib/email-campaigns/config';
import { drainEmailCampaigns } from '@/lib/email-campaigns/drain';
import { sendBatch } from '@/lib/email-campaigns/resend-batch';
import { isSenderReady } from '@/lib/email-campaigns/shop';

// One batch per run. The loop stops sending one by one at RUN_BUDGET_MS (40 s),
// well inside this ceiling.
export const maxDuration = 60;

// Every-minute Vercel Cron: sends the next batch of the running email campaign.
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const config = loadEmailCampaignConfig();

  try {
    const summary = await drainEmailCampaigns({
      store: campaignStore,
      send: (emails, key) => sendBatch(emails, { idempotencyKey: key }),
      dryRun: config.dryRun,
      batchSize: config.batchSize,
      senderReady: isSenderReady({ real: true }),
    });
    return NextResponse.json(summary);
  } catch (error) {
    console.error(`Email campaign cron error: ${describeError(error)}`);
    return NextResponse.json({ error: 'Run failed' }, { status: 500 });
  }
}
