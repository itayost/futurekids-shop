import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { workChanged } from '@/lib/cron-work';
import { startCampaign, whyNotStarted, type StartInput, type StartRefusal } from '@/lib/email-campaigns/campaigns';
import { loadEmailCampaignConfig } from '@/lib/email-campaigns/config';
import { emailProblems } from '@/lib/email-campaigns/content';
import { loadEmail } from '@/lib/email-campaigns/drafts';
import { SENDER_NOT_READY, isSenderReady } from '@/lib/email-campaigns/shop';
import type { Audience } from '@/lib/email-campaigns/types';
import { isPositiveSafeInteger, parsePositiveId } from '@/lib/wa-marketing/campaign-api';

const TEXT = {
  badRequest: 'בקשה לא תקינה.',
  notFound: 'המייל לא נמצא.',
  modeChanged: 'מצב השליחה השתנה. כדאי לרענן את העמוד.',
  problems: 'יש בנוסח דברים לתקן לפני השליחה.',
  notADraft: 'המייל כבר נשלח או נמחק.',
  notTested: 'צריך לשלוח בדיקה של הנוסח הנוכחי לפני השליחה.',
  otherOpen: 'מייל אחר נשלח עכשיו. אפשר לשלוח כשהוא יסתיים.',
  unclear: 'השליחה לא התחילה. כדאי לרענן את העמוד ולנסות שוב.',
  failed: 'שגיאה, כדאי לנסות שוב.',
} as const;

const error = (text: string, status: number) => NextResponse.json({ error: text }, { status });

const MAX_COUNT = 2_147_483_647;

/** The body as a start input, or null when any field is missing or of the wrong kind. */
async function readStart(request: Request, id: number): Promise<StartInput | null> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) return null;
  const { audience, confirmedCount, revision, dryRun } = body as Record<string, unknown>;
  if (audience !== 'all' && audience !== 'non_buyers') return null;
  if (typeof confirmedCount !== 'number' || !Number.isSafeInteger(confirmedCount)) return null;
  if (confirmedCount < 0 || confirmedCount > MAX_COUNT) return null;
  if (!isPositiveSafeInteger(revision) || typeof dryRun !== 'boolean') return null;
  return { id, audience: audience as Audience, confirmedCount, revision, dryRun };
}

function refusalResponse(refusal: StartRefusal) {
  switch (refusal.kind) {
    case 'count':
      return NextResponse.json({ count: refusal.count }, { status: 409 });
    case 'not-draft':
      return error(TEXT.notADraft, 409);
    case 'not-tested':
      return error(TEXT.notTested, 409);
    case 'other-open':
      return error(TEXT.otherOpen, 409);
    default:
      return error(TEXT.unclear, 409);
  }
}

/** Starts a campaign to the club: the riskiest action, so every guard runs before it. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return unauthorized();

  const id = parsePositiveId((await context.params).id);
  if (id === null) return error(TEXT.badRequest, 400);
  const input = await readStart(request, id);
  if (!input) return error(TEXT.badRequest, 400);

  if (input.dryRun !== loadEmailCampaignConfig().dryRun) return error(TEXT.modeChanged, 409);
  if (!input.dryRun && !isSenderReady({ real: true })) return error(SENDER_NOT_READY, 409);

  try {
    const email = await loadEmail(id);
    if (!email) return error(TEXT.notFound, 404);
    const problems = emailProblems(email.content);
    if (problems.length > 0) return NextResponse.json({ error: TEXT.problems, problems }, { status: 409 });

    if (await startCampaign(input)) return NextResponse.json({ ok: true }, { status: 201 });
    return refusalResponse(await whyNotStarted(input));
  } catch (e) {
    console.error('Admin email send error:', describeError(e));
    return error(TEXT.failed, 500);
  } finally {
    // Also after an error: the campaign may have started before it.
    workChanged('email-campaigns');
  }
}
