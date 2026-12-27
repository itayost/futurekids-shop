import { NextRequest, NextResponse } from 'next/server';
import { describeError } from '@/lib/cart-sequence/redact';
import { hasWork, workChanged } from '@/lib/cron-work';
import * as campaignStore from '@/lib/email-campaigns/campaigns';
import { loadEmailCampaignConfig } from '@/lib/email-campaigns/config';
import { drainEmailCampaigns } from '@/lib/email-campaigns/drain';
import { sendBatch } from '@/lib/email-campaigns/resend-batch';
import { isSenderReady } from '@/lib/email-campaigns/shop';
import { isQuietHours } from '@/lib/quiet-hours';

// One batch per run. The loop starts no call to Resend after LAST_SEND_START_MS (35 s),
// so a call that takes the whole fetch timeout and the writes after it end inside this
// ceiling. Keep it equal to FUNCTION_LIMIT_MS in the drain.
export const maxDuration = 60;

// Every-minute Vercel Cron: sends the next batch of the running email campaign.
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const config = loadEmailCampaignConfig();
  const now = new Date();
  const isQuiet = isQuietHours(now);
  let ran = false;

  try {
    // Outside quiet hours an idle run stops here, before the database.
    if (!isQuiet && !(await hasWork('email-campaigns', now))) return NextResponse.json({ idle: true });
    ran = !isQuiet;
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
  } finally {
    if (ran) workChanged('email-campaigns');
  }
}
