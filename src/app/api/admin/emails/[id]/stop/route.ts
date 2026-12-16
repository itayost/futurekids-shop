import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { stopCampaign } from '@/lib/email-campaigns/campaigns';
import { parsePositiveId } from '@/lib/wa-marketing/campaign-api';

const TEXT = {
  badRequest: 'בקשה לא תקינה.',
  notOpen: 'אין שליחה פתוחה לעצור.',
  failed: 'שגיאה, כדאי לנסות שוב.',
} as const;

const error = (text: string, status: number) => NextResponse.json({ error: text }, { status });

/** Stops an open campaign: people not yet sent are cancelled. */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return unauthorized();
  const id = parsePositiveId((await context.params).id);
  if (id === null) return error(TEXT.badRequest, 400);
  try {
    const cancelled = await stopCampaign(id);
    if (cancelled === null) return error(TEXT.notOpen, 409);
    return NextResponse.json({ cancelled });
  } catch (e) {
    console.error('Admin email stop error:', describeError(e));
    return error(TEXT.failed, 500);
  }
}
