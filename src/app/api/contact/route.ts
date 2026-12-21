import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  buildContactEmail,
  CONTACT_EMAIL,
  CONTACT_FAILED_TEXT,
  parseContactMessage,
  type ContactMessage,
} from '@/lib/contact-message';
import { sendEmail } from '@/lib/email';
import { clientIp, rateLimitAllows } from '@/lib/rate-limit';

const CONTACT_LIMIT = { scope: 'contact', limit: 10, windowSeconds: 60 * 60 };

const refuse = (message: string, status: number) =>
  NextResponse.json({ success: false, message }, { status });

// The same message has the same key, so sending it again (a second press, a
// retry after a lost answer) never puts a second copy in the shop's inbox.
function messageKey({ name, email, subject, message }: ContactMessage): string {
  const content = JSON.stringify([name, email, subject, message]);
  return `contact/${createHash('sha256').update(content).digest('hex')}`;
}

// Emails a contact form message to the shop, with the visitor as the reply address.
export async function POST(request: NextRequest) {
  const body: Record<string, unknown> = (await request.json().catch(() => null)) ?? {};

  // Bots fill the hidden field; answer success without doing anything.
  if (typeof body.website === 'string' && body.website.trim()) {
    return NextResponse.json({ success: true });
  }

  const contact = parseContactMessage(body);
  if (!contact) return refuse('חסרים פרטים, או שכתובת המייל לא תקינה', 400);

  if (!(await rateLimitAllows({ ...CONTACT_LIMIT, ip: clientIp(request) }))) {
    return refuse('נשלחו יותר מדי הודעות, נסו שוב מאוחר יותר', 429);
  }

  const isSent = await sendEmail({
    toEmail: CONTACT_EMAIL,
    replyTo: contact.email,
    idempotencyKey: messageKey(contact),
    ...buildContactEmail(contact),
  });
  return isSent ? NextResponse.json({ success: true }) : refuse(CONTACT_FAILED_TEXT, 502);
}
