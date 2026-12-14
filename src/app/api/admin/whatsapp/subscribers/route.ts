import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { listSubscribers } from '@/lib/wa-marketing/subscribers';

// Read-only view of the WhatsApp mailing list, newest consent first.
export async function GET() {
  if (!(await isAdmin())) return unauthorized();

  try {
    return NextResponse.json({ subscribers: await listSubscribers() });
  } catch (error) {
    console.error('Admin WhatsApp subscribers error:', describeError(error));
    return NextResponse.json({ error: 'שגיאה בטעינת רשימת התפוצה' }, { status: 500 });
  }
}
