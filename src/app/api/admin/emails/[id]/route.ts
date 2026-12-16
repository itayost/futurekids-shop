import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import type { EmailPayload } from '@/lib/email-campaigns/admin-types';
import { emailResults } from '@/lib/email-campaigns/campaigns';
import { emailProblems } from '@/lib/email-campaigns/content';
import { deleteDraft, loadEmail } from '@/lib/email-campaigns/drafts';
import { parsePositiveId } from '@/lib/wa-marketing/campaign-api';

const TEXT = {
  badRequest: 'בקשה לא תקינה.',
  notFound: 'המייל לא נמצא.',
  notADraft: 'אפשר למחוק רק טיוטה.',
  failed: 'שגיאה בטעינת המייל',
  deleteFailed: 'שגיאה במחיקת המייל',
} as const;

type Context = { params: Promise<{ id: string }> };

const badRequest = () => NextResponse.json({ error: TEXT.badRequest }, { status: 400 });

export async function GET(_request: Request, context: Context) {
  if (!(await isAdmin())) return unauthorized();
  const id = parsePositiveId((await context.params).id);
  if (id === null) return badRequest();
  try {
    const email = await loadEmail(id);
    if (!email) return NextResponse.json({ error: TEXT.notFound }, { status: 404 });
    const results = email.status === 'draft' ? null : await emailResults(id);
    const payload: EmailPayload = { email, results, problems: emailProblems(email.content) };
    return NextResponse.json(payload);
  } catch (error) {
    console.error('Admin email read error:', describeError(error));
    return NextResponse.json({ error: TEXT.failed }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: Context) {
  if (!(await isAdmin())) return unauthorized();
  const id = parsePositiveId((await context.params).id);
  if (id === null) return badRequest();
  try {
    if (!(await deleteDraft(id))) return NextResponse.json({ error: TEXT.notADraft }, { status: 409 });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Admin email delete error:', describeError(error));
    return NextResponse.json({ error: TEXT.deleteFailed }, { status: 500 });
  }
}
