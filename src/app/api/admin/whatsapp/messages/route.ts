import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { loadMarketingConfig, type MarketingConfig } from '@/lib/whatsapp/config';
import { GraphClient } from '@/lib/whatsapp/graph';
import { TemplateApi, type MessageImage } from '@/lib/whatsapp/template-api';
import { accessTokenFor } from '@/lib/whatsapp/token';
import { MAX_IMAGE_BYTES, type DraftProblem, type MessageDraft } from '@/lib/wa-marketing/compose';
import { imagesEnabled, readImage, storeImage } from '@/lib/wa-marketing/images';
import { listMessages, syncMessages } from '@/lib/wa-marketing/messages';
import { submitMessage } from '@/lib/wa-marketing/submit';
import type { MessagesPayload } from '@/lib/wa-marketing/types';

export const maxDuration = 60;

const POSITIVE_INTEGER = /^[1-9]\d*$/;

const ERROR_TEXT = {
  notConfigured: 'הוואטסאפ עוד לא מוגדר באתר.',
  badRequest: 'הבקשה לא תקינה. רעננו את הדף ונסו שוב.',
  sendFailed: 'שגיאה בשליחת ההודעה. נסו שוב.',
  listFailed: 'שגיאה בטעינת ההודעות',
} as const;

const PROBLEM = {
  imagesOff: { field: 'image', text: 'אי אפשר לצרף תמונה כרגע.' },
  imageTooBig: { field: 'image', text: 'התמונה גדולה מדי: עד 4MB.' },
  imageType: { field: 'image', text: 'התמונה צריכה להיות JPG או PNG.' },
} as const satisfies Record<string, DraftProblem>;

function templateApiFor(config: MarketingConfig): TemplateApi {
  const graph = new GraphClient({ accessToken: accessTokenFor(config.token, config.phoneNumberId) });
  return new TemplateApi({ graph, wabaId: config.wabaId, appId: config.appId });
}

function field(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

function badRequest(problems: DraftProblem[]) {
  return NextResponse.json({ problems }, { status: 400 });
}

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
    return NextResponse.json({ error: ERROR_TEXT.listFailed }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return unauthorized();

  const config = loadMarketingConfig();
  if (!config) return NextResponse.json({ error: ERROR_TEXT.notConfigured }, { status: 503 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: ERROR_TEXT.badRequest }, { status: 400 });
  }

  const replacesText = field(form, 'replacesId').trim();
  if (replacesText !== '' && !(POSITIVE_INTEGER.test(replacesText) && Number.isSafeInteger(Number(replacesText)))) {
    return NextResponse.json({ error: ERROR_TEXT.badRequest }, { status: 400 });
  }
  const replacesId = replacesText === '' ? null : Number(replacesText);

  const draft: MessageDraft = {
    title: field(form, 'title'),
    body: field(form, 'body'),
    buttonLabel: field(form, 'buttonLabel'),
    buttonUrl: field(form, 'buttonUrl'),
  };

  let image: MessageImage | null = null;
  const file = form.get('image');
  if (file instanceof File && file.size > 0) {
    if (!imagesEnabled(config.appId)) return badRequest([PROBLEM.imagesOff]);
    if (file.size > MAX_IMAGE_BYTES) return badRequest([PROBLEM.imageTooBig]);
    image = readImage(new Uint8Array(await file.arrayBuffer()));
    if (!image) return badRequest([PROBLEM.imageType]);
  }

  try {
    const result = await submitMessage(
      { draft, image, replacesId },
      {
        api: templateApiFor(config),
        storeImage,
        now: () => new Date(),
      },
    );

    if (result.ok) return NextResponse.json({ id: result.id }, { status: 201 });
    if ('problems' in result) return badRequest(result.problems);
    return NextResponse.json({ metaError: result.metaError }, { status: 502 });
  } catch (error) {
    console.error('Admin WhatsApp message submit error:', describeError(error));
    return NextResponse.json({ error: ERROR_TEXT.sendFailed }, { status: 500 });
  }
}
