import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { CAMPAIGN_ERROR, parsePositiveId } from '@/lib/wa-marketing/campaign-api';
import { removeMessage } from '@/lib/wa-marketing/drafts';

const NOT_REMOVABLE = 'אי אפשר למחוק את ההודעה: היא כבר נשלחה, או שנמחקה קודם.';
const REMOVE_FAILED = 'ההודעה לא נמחקה. אפשר לנסות שוב.';

/** Removes a message that never went out. What Meta has of it stays there and does nothing. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return unauthorized();
  const id = parsePositiveId((await context.params).id);
  if (id === null) return NextResponse.json({ error: CAMPAIGN_ERROR.badRequest }, { status: 400 });

  try {
    if (!(await removeMessage(id))) return NextResponse.json({ error: NOT_REMOVABLE }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Admin WhatsApp message removal error:', describeError(error));
    return NextResponse.json({ error: REMOVE_FAILED }, { status: 500 });
  }
}
