import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { workChanged } from '@/lib/cron-work';
import { resumeCampaign } from '@/lib/email-campaigns/campaigns';
import { parsePositiveId } from '@/lib/wa-marketing/campaign-api';

const TEXT = {
  badRequest: 'בקשה לא תקינה.',
  notPaused: 'השליחה לא עצרה, אין מה להמשיך.',
  failed: 'שגיאה, כדאי לנסות שוב.',
} as const;

const error = (text: string, status: number) => NextResponse.json({ error: text }, { status });

/** Resumes a paused campaign. */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return unauthorized();
  const id = parsePositiveId((await context.params).id);
  if (id === null) return error(TEXT.badRequest, 400);
  try {
    if (!(await resumeCampaign(id))) return error(TEXT.notPaused, 409);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('Admin email resume error:', describeError(e));
    return error(TEXT.failed, 500);
  } finally {
    workChanged('email-campaigns');
  }
}
