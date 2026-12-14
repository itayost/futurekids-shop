import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { loadMarketingConfig } from '@/lib/whatsapp/config';
import { templateApiFor } from '@/lib/whatsapp/template-api';
import { CAMPAIGN_ERROR, isPositiveSafeInteger } from '@/lib/wa-marketing/campaign-api';
import type { SavedDraft } from '@/lib/wa-marketing/drafts';
import { imagesEnabled, loadStoredImage } from '@/lib/wa-marketing/images';
import { listMessages, syncMessages } from '@/lib/wa-marketing/messages';
import { submitDraft } from '@/lib/wa-marketing/submit';
import type { MessagesPayload } from '@/lib/wa-marketing/types';

export const maxDuration = 60;

const LIST_FAILED = 'שגיאה בטעינת ההודעות';
// Meta may have it by now, so never "try again".
const SUBMIT_FAILED = 'לא ברור אם ההודעה נשלחה לאישור. כדאי לבדוק ברשימת ההודעות.';

// Meta's answer is only a refresh: when it is not reachable the stored list is
// still shown, and the page says the statuses may be out of date.
export async function GET() {
  if (!(await isAdmin())) return unauthorized();

  const config = loadMarketingConfig();
  let refreshed = false;
  if (config) {
    try {
      await syncMessages(templateApiFor(config));
      refreshed = true;
    } catch (error) {
      console.error('Admin WhatsApp messages refresh error:', describeError(error));
    }
  }

  try {
    const payload: MessagesPayload = {
      messages: await listMessages(),
      refreshed,
      imagesEnabled: imagesEnabled(config?.appId ?? null),
    };
    return NextResponse.json(payload);
  } catch (error) {
    console.error('Admin WhatsApp messages list error:', describeError(error));
    return NextResponse.json({ error: LIST_FAILED }, { status: 500 });
  }
}

async function readDraft(request: Request): Promise<SavedDraft | null> {
  try {
    const body = (await request.json()) as { draftId?: unknown; revision?: unknown } | null;
    if (!body || !isPositiveSafeInteger(body.draftId) || !isPositiveSafeInteger(body.revision)) return null;
    return { id: body.draftId, revision: body.revision };
  } catch {
    return null;
  }
}

/** Sends a saved draft to Meta for approval. What it says was stored by the drafts route. */
export async function POST(request: Request) {
  if (!(await isAdmin())) return unauthorized();

  const config = loadMarketingConfig();
  if (!config) return NextResponse.json({ error: CAMPAIGN_ERROR.notConfigured }, { status: 503 });
  const draft = await readDraft(request);
  if (!draft) return NextResponse.json({ error: CAMPAIGN_ERROR.badRequest }, { status: 400 });

  try {
    const result = await submitDraft(draft, {
      api: templateApiFor(config),
      loadImage: loadStoredImage,
      now: () => new Date(),
    });
    if (result.ok) return NextResponse.json({ ok: true });
    if ('problems' in result) return NextResponse.json({ problems: result.problems }, { status: 400 });
    if ('gone' in result) return NextResponse.json({ error: CAMPAIGN_ERROR.notADraft }, { status: 409 });
    return NextResponse.json({ metaError: result.metaError }, { status: 502 });
  } catch (error) {
    console.error('Admin WhatsApp message submit error:', describeError(error));
    return NextResponse.json({ error: SUBMIT_FAILED }, { status: 500 });
  }
}
