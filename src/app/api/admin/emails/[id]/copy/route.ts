import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { copyEmail } from '@/lib/email-campaigns/drafts';
import { parsePositiveId } from '@/lib/wa-marketing/campaign-api';

const TEXT = {
  badRequest: 'בקשה לא תקינה.',
  notFound: 'המייל לא נמצא.',
  failed: 'שגיאה בהעתקת המייל',
} as const;

/** A random id the screen made for itself. */
const EDITOR = /^[\w-]{1,64}$/;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return unauthorized();
  const id = parsePositiveId((await context.params).id);
  let editor: unknown;
  try {
    editor = ((await request.json()) as { editor?: unknown } | null)?.editor;
  } catch {
    editor = undefined;
  }
  if (id === null || typeof editor !== 'string' || !EDITOR.test(editor)) {
    return NextResponse.json({ error: TEXT.badRequest }, { status: 400 });
  }
  try {
    const copyId = await copyEmail(id, editor);
    if (copyId === null) return NextResponse.json({ error: TEXT.notFound }, { status: 404 });
    return NextResponse.json({ id: copyId }, { status: 201 });
  } catch (error) {
    console.error('Admin email copy error:', describeError(error));
    return NextResponse.json({ error: TEXT.failed }, { status: 500 });
  }
}
