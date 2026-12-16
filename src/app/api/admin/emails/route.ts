import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import type { EmailsPayload } from '@/lib/email-campaigns/admin-types';
import { countAudiences } from '@/lib/email-campaigns/campaigns';
import { loadEmailCampaignConfig } from '@/lib/email-campaigns/config';
import { listEmails } from '@/lib/email-campaigns/drafts';
import { isSenderReady } from '@/lib/email-campaigns/shop';
import { isQuietHours } from '@/lib/quiet-hours';

const TEXT = { failed: 'שגיאה בטעינת המיילים' } as const;

export async function GET() {
  if (!(await isAdmin())) return unauthorized();
  try {
    const [emails, audiences] = await Promise.all([listEmails(), countAudiences()]);
    const { dryRun, batchSize } = loadEmailCampaignConfig();
    const payload: EmailsPayload = {
      emails,
      audiences,
      dryRun,
      batchSize,
      quiet: isQuietHours(new Date()),
      senderReady: isSenderReady({ real: true }),
    };
    return NextResponse.json(payload);
  } catch (error) {
    console.error('Admin emails list error:', describeError(error));
    return NextResponse.json({ error: TEXT.failed }, { status: 500 });
  }
}
