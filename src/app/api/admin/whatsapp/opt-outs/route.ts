import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { removeFromMarketing } from '@/lib/marketing-removal';
import { readPhone } from '@/lib/wa-marketing/campaign-api';
import { POPUP_PHONE_ERROR } from '@/lib/whatsapp/consent-text';
import { maskPhone, normalizeIsraeliMobile } from '@/lib/whatsapp/phone';

// The owner takes one number off all marketing, for a person who asked in words
// the webhook does not act on. No message goes out, so this works in dry run and
// before WhatsApp is configured. Repeating it is safe.
export async function POST(request: Request) {
  if (!(await isAdmin())) return unauthorized();

  const parsed = normalizeIsraeliMobile(await readPhone(request));
  if (!parsed.ok) return NextResponse.json({ error: POPUP_PHONE_ERROR }, { status: 400 });

  try {
    await removeFromMarketing({ kind: 'phone', value: parsed.e164 });
    return NextResponse.json({ removed: true });
  } catch (error) {
    console.error(`Admin WhatsApp removal ${maskPhone(parsed.e164)} not completed: ${describeError(error)}`);
    return NextResponse.json({ error: 'ההסרה לא הושלמה. נסו שוב.' }, { status: 500 });
  }
}
