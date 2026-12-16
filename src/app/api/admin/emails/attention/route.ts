import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import type { EmailAttention } from '@/lib/email-campaigns/admin-types';
import { openCampaign } from '@/lib/email-campaigns/campaigns';

const TEXT = { failed: 'שגיאה בטעינת המיילים' } as const;

/** True when the open campaign is stopped and waits for the owner. */
export async function GET() {
  if (!(await isAdmin())) return unauthorized();
  try {
    const open = await openCampaign();
    const payload: EmailAttention = { stopped: open?.status === 'paused' };
    return NextResponse.json(payload);
  } catch (error) {
    console.error('Admin emails attention error:', describeError(error));
    return NextResponse.json({ error: TEXT.failed }, { status: 500 });
  }
}
