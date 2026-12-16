import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { memberFirstName } from '@/lib/email-campaigns/campaigns';
import { emailProblems } from '@/lib/email-campaigns/content';
import { loadEmail, markTested } from '@/lib/email-campaigns/drafts';
import { campaignUnsubscribeUrl, withUtm } from '@/lib/email-campaigns/links';
import { renderCampaignEmail } from '@/lib/email-campaigns/render';
import { sendBatch, type BatchResult } from '@/lib/email-campaigns/resend-batch';
import { SENDER_NOT_READY, isSenderReady } from '@/lib/email-campaigns/shop';
import { rateLimitAllows } from '@/lib/rate-limit';
import { isPositiveSafeInteger, parsePositiveId } from '@/lib/wa-marketing/campaign-api';

const TEXT = {
  badRequest: 'בקשה לא תקינה.',
  badAddress: 'כתובת המייל לא תקינה.',
  notFound: 'המייל לא נמצא.',
  notADraft: 'המייל כבר נשלח או נמחק.',
  revisionChanged: 'הנוסח השתנה במסך אחר. כדאי לרענן את העמוד.',
  problems: 'יש בנוסח דברים לתקן לפני הבדיקה.',
  tooMany: 'אפשר לשלוח עד 10 בדיקות בשעה. כדאי לנסות שוב מאוחר יותר.',
  failed: 'שגיאה, כדאי לנסות שוב.',
  invalid: 'שירות המיילים לא קיבל את המייל. כדאי לבדוק את הכתובת.',
  rateLimited: 'שירות המיילים עמוס כרגע. כדאי לנסות שוב בעוד דקה.',
  quota: 'נגמרה מכסת המיילים. אפשר לנסות שוב אחרי שהיא מתחדשת.',
  notConnected: 'שירות המיילים לא מחובר כרגע. צריך לבדוק את ההגדרות.',
  unknown: 'לא ברור אם המייל נשלח. כדאי לבדוק את תיבת הדואר לפני שמנסים שוב.',
} as const;

const MAX_ADDRESS_LENGTH = 254;
const ADDRESS_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TEST_LIMIT = { scope: 'email-test', limit: 10, windowSeconds: 3600 } as const;

const error = (text: string, status: number) => NextResponse.json({ error: text }, { status });

/** The address and revision of the body; the address is trimmed. Null when either is missing. */
async function readBody(request: Request): Promise<{ to: string; revision: number } | null> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) return null;
  const { to, revision } = body as Record<string, unknown>;
  if (typeof to !== 'string' || !isPositiveSafeInteger(revision)) return null;
  return { to: to.trim(), revision };
}

// Unprocessable: Resend refused the address.
const REFUSED_ADDRESS = 422;
const NOT_NOW = 409;
// Bad gateway: it is not known whether Resend sent it.
const NOT_KNOWN = 502;

/**
 * The words and status for a test that was not confirmed sent. Every outcome but
 * unknown sent nothing, so it is a 4xx the screen shows in place; only unknown,
 * where the email may have gone out, stays a 502.
 */
function failureOf(result: Exclude<BatchResult, { kind: 'sent' }>): { text: string; status: number } {
  switch (result.kind) {
    case 'invalid':
      return { text: TEXT.invalid, status: REFUSED_ADDRESS };
    case 'rate-limited':
      return { text: TEXT.rateLimited, status: NOT_NOW };
    case 'quota':
      return { text: TEXT.quota, status: NOT_NOW };
    case 'auth':
    case 'not-configured':
      return { text: TEXT.notConnected, status: NOT_NOW };
    default:
      return { text: TEXT.unknown, status: NOT_KNOWN };
  }
}

/** Sends one test email to one address, always for real, and records that this revision was tested. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return unauthorized();

  const id = parsePositiveId((await context.params).id);
  const body = await readBody(request);
  if (id === null || !body) return error(TEXT.badRequest, 400);
  const { to, revision } = body;
  if (to.length > MAX_ADDRESS_LENGTH || !ADDRESS_PATTERN.test(to)) return error(TEXT.badAddress, 400);

  try {
    const email = await loadEmail(id);
    if (!email) return error(TEXT.notFound, 404);
    if (email.status !== 'draft') return error(TEXT.notADraft, 409);
    if (email.revision !== revision) return error(TEXT.revisionChanged, 409);
    const problems = emailProblems(email.content);
    if (problems.length > 0) return NextResponse.json({ error: TEXT.problems, problems }, { status: 409 });
    if (!isSenderReady({ real: false })) return error(SENDER_NOT_READY, 409);

    if (!(await rateLimitAllows({ ...TEST_LIMIT, ip: String(id) }))) return error(TEXT.tooMany, 429);

    const firstName = await memberFirstName(to);
    // The click route refuses drafts, so the test button goes straight to the target.
    const rendered = renderCampaignEmail({
      content: email.content,
      firstName,
      links: { click: withUtm(email.content.buttonUrl, id), unsubscribe: campaignUnsubscribeUrl(to, id) },
      kind: 'test',
    });
    const result = await sendBatch(
      [{ to, toName: firstName, campaignId: id, ...rendered }],
      { idempotencyKey: `email-test/${id}/${randomUUID()}` },
    );
    if (result.kind !== 'sent') {
      console.warn(`Admin email test send ${id}: ${result.kind}`, 'message' in result ? describeError(result.message) : '');
      const failure = failureOf(result);
      return error(failure.text, failure.status);
    }

    const sentAt = new Date().toISOString();
    const tested = await markTested(id, revision);
    return NextResponse.json({ sentAt, tested });
  } catch (e) {
    console.error('Admin email test send error:', describeError(e));
    return error(TEXT.failed, 500);
  }
}
