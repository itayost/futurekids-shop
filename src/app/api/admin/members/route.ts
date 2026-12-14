import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { loadPeople } from '@/lib/people-store';

// Everyone the owner can look up: club members and whoever was removed.
export async function GET() {
  if (!(await isAdmin())) return unauthorized();

  try {
    return NextResponse.json({ people: await loadPeople() });
  } catch (error) {
    console.error(`Admin people list failed: ${describeError(error)}`);
    return NextResponse.json({ error: 'שגיאה בטעינת חברי המועדון' }, { status: 500 });
  }
}
