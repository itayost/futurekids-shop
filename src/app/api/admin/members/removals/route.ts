import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { readAddress, type Address } from '@/lib/admin/people';
import { describeError } from '@/lib/cart-sequence/redact';
import { removeFromMarketing } from '@/lib/marketing-removal';

async function addressFrom(request: Request): Promise<Address | null> {
  const body = (await request.json().catch(() => null)) as { address?: unknown } | null;
  return typeof body?.address === 'string' ? readAddress(body.address) : null;
}

// The owner removes a person from all marketing, or blocks an address in
// advance. Nothing is sent to anyone, and repeating it is safe.
export async function POST(request: Request) {
  if (!(await isAdmin())) return unauthorized();

  const address = await addressFrom(request);
  if (!address) return NextResponse.json({ error: 'צריך מייל או נייד' }, { status: 400 });

  try {
    await removeFromMarketing(address);
    return NextResponse.json({ removed: true });
  } catch (error) {
    console.error(`Admin removal not completed: ${describeError(error)}`);
    return NextResponse.json({ error: 'ההסרה לא הושלמה' }, { status: 500 });
  }
}
