import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { isWhatsAppQuietHours } from '@/lib/quiet-hours';
import { CAMPAIGN_ERROR, parsePositiveId } from '@/lib/wa-marketing/campaign-api';
import { templateSendInput } from '@/lib/wa-marketing/drain';
import { failureKind, pauseNote } from '@/lib/wa-marketing/failures';
import { findListedFirstName, loadTestSendMessage } from '@/lib/wa-marketing/test-send';
import { WhatsAppClient } from '@/lib/whatsapp/client';
import { loadMarketingConfig } from '@/lib/whatsapp/config';
import { POPUP_PHONE_ERROR } from '@/lib/whatsapp/consent-text';
import { WhatsAppSendError } from '@/lib/whatsapp/graph';
import { recordWhatsappBlock } from '@/lib/whatsapp/opt-out-store';
import { maskPhone, normalizeIsraeliMobile } from '@/lib/whatsapp/phone';
import { accessTokenFor } from '@/lib/whatsapp/token';

export const maxDuration = 60;

const TEXT = {
  notApproved: 'אפשר לשלוח רק הודעה ש-Meta אישרה.',
  notListed: 'אפשר לשלוח ניסיון רק למספר שנרשם לוואטסאפ דרך האתר.',
  quiet: 'אי אפשר לשלוח בלילה ובשבת.',
  failed: 'שגיאה בשליחת הניסיון. נסו שוב.',
  blocked: 'המספר הזה חסם הודעות שיווקיות בוואטסאפ.',
  retryLater: 'Meta לא זמינה כרגע. נסו שוב בעוד כמה דקות.',
  unclear: 'לא ברור אם ההודעה נשלחה. כדאי לבדוק בטלפון לפני ששולחים שוב.',
} as const;

function error(text: string, status: number) {
  return NextResponse.json({ error: text }, { status });
}

async function readPhone(request: Request): Promise<string | null> {
  try {
    const body = (await request.json()) as { phone?: unknown } | null;
    return body && typeof body.phone === 'string' ? body.phone : null;
  } catch {
    return null;
  }
}

/** What the person is told about a refusal. The raw error stays in the log. */
async function refusalText(failure: unknown, phone: string): Promise<string> {
  const kind = failureKind(failure);
  const code = failure instanceof WhatsAppSendError ? failure.code : null;
  switch (kind) {
    case 'account':
      return code === null ? TEXT.unclear : pauseNote(code);
    case 'recipient':
      return `Meta לא העבירה את ההודעה למספר הזה (קוד ${code}).`;
    case 'opted-out':
      try {
        await recordWhatsappBlock(phone);
      } catch (e) {
        console.error(`Admin WhatsApp test send ${maskPhone(phone)}: block not recorded: ${describeError(e)}`);
      }
      return TEXT.blocked;
    case 'retry-later':
      return TEXT.retryLater;
    default:
      return TEXT.unclear;
  }
}

/** Sends one approved message to one number that is on the list: the same call a campaign makes, written nowhere. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return unauthorized();

  const id = parsePositiveId((await context.params).id);
  const rawPhone = await readPhone(request);
  if (id === null || rawPhone === null) return error(CAMPAIGN_ERROR.badRequest, 400);
  const parsed = normalizeIsraeliMobile(rawPhone);
  if (!parsed.ok) return error(POPUP_PHONE_ERROR, 400);
  const phone = parsed.e164;

  const config = loadMarketingConfig();
  if (!config) return error(CAMPAIGN_ERROR.notConfigured, 503);

  let message;
  let firstName;
  try {
    message = await loadTestSendMessage(id);
    if (!message || !message.approved) return error(TEXT.notApproved, 409);
    firstName = await findListedFirstName(phone);
  } catch (e) {
    console.error('Admin WhatsApp test send lookup error:', describeError(e));
    return error(TEXT.failed, 500);
  }
  if (firstName === null) return error(TEXT.notListed, 409);
  if (isWhatsAppQuietHours(new Date())) return error(TEXT.quiet, 409);

  const who = maskPhone(phone);
  if (config.dryRun) {
    console.info(`Admin WhatsApp test send ${who}: dry run, nothing sent`);
    return NextResponse.json({ sent: false });
  }

  const input = templateSendInput({
    phone,
    firstName,
    templateName: message.templateName,
    usesName: message.usesName,
    imageUrl: message.imageUrl,
  });
  try {
    const client = new WhatsAppClient({
      phoneNumberId: config.phoneNumberId,
      accessToken: accessTokenFor(config.token, config.phoneNumberId),
    });
    await client.sendTemplate(input);
    return NextResponse.json({ sent: true });
  } catch (e) {
    console.warn(`Admin WhatsApp test send ${who}: ${describeError(e)}`);
    return error(await refusalText(e, phone), 502);
  }
}
