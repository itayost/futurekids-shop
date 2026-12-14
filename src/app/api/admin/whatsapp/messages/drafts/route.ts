import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { CAMPAIGN_ERROR, parsePositiveId } from '@/lib/wa-marketing/campaign-api';
import { MAX_IMAGE_BYTES, metaTemplateName, type DraftProblem, type MessageDraft } from '@/lib/wa-marketing/compose';
import { saveDraft, storedImageOf } from '@/lib/wa-marketing/drafts';
import { imagesEnabled, readImage, storeImage } from '@/lib/wa-marketing/images';
import { loadMarketingConfig } from '@/lib/whatsapp/config';

export const maxDuration = 60;

const SAVE_FAILED = 'שגיאה בשמירת הטיוטה';

/** Room for a text that is still too long for Meta: the owner shortens it, the server never cuts it. */
const MAX_LENGTH: Record<keyof MessageDraft, number> = { title: 300, body: 10_000, buttonLabel: 300, buttonUrl: 4_000 };

const PROBLEM = {
  imagesOff: { field: 'image', text: 'אי אפשר לצרף תמונה כרגע.' },
  imageTooBig: { field: 'image', text: 'התמונה גדולה מדי: עד 4MB.' },
  imageType: { field: 'image', text: 'התמונה צריכה להיות JPG או PNG.' },
  imageNotStored: { field: 'image', text: 'לא הצלחנו לשמור את התמונה. נסו שוב.' },
} as const satisfies Record<string, DraftProblem>;

const badRequest = () => NextResponse.json({ error: CAMPAIGN_ERROR.badRequest }, { status: 400 });

interface DraftForm {
  id: number | null;
  fixesId: number | null;
  /** The message whose stored picture this draft uses: itself, or the one it was copied from. */
  imageFrom: number | null;
  draft: MessageDraft;
  image: File | null;
}

/** An optional id: null when it is empty, undefined when it is not an id. */
function optionalId(text: string): number | null | undefined {
  return text === '' ? null : (parsePositiveId(text) ?? undefined);
}

async function readForm(request: Request): Promise<DraftForm | null> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return null;
  }
  const text = (key: string): string => {
    const value = form.get(key);
    return typeof value === 'string' ? value : '';
  };

  const id = optionalId(text('id'));
  const fixesId = optionalId(text('fixesId'));
  const imageFrom = optionalId(text('imageFrom'));
  if (id === undefined || fixesId === undefined || imageFrom === undefined) return null;

  const draft: MessageDraft = {
    title: text('title'),
    body: text('body'),
    buttonLabel: text('buttonLabel'),
    buttonUrl: text('buttonUrl'),
  };
  const keys = Object.keys(MAX_LENGTH) as Array<keyof MessageDraft>;
  if (keys.some((key) => draft[key].length > MAX_LENGTH[key])) return null;

  const file = form.get('image');
  return { id, fixesId, imageFrom, draft, image: file instanceof File && file.size > 0 ? file : null };
}

/** Stores a picture the owner just chose. Its address, or what is wrong with it. */
async function keepPicture(file: File, appId: string | null): Promise<string | DraftProblem> {
  if (!imagesEnabled(appId)) return PROBLEM.imagesOff;
  if (file.size > MAX_IMAGE_BYTES) return PROBLEM.imageTooBig;
  const image = readImage(new Uint8Array(await file.arrayBuffer()));
  if (!image) return PROBLEM.imageType;
  try {
    return await storeImage(image, metaTemplateName(new Date()));
  } catch (error) {
    console.error('WhatsApp image storage failed:', describeError(error));
    return PROBLEM.imageNotStored;
  }
}

/**
 * Keeps a message while it is being written. A new picture comes as a file once;
 * after that the form only names the message that holds it, and the address is
 * read from our own table.
 */
export async function PUT(request: Request) {
  if (!(await isAdmin())) return unauthorized();

  const config = loadMarketingConfig();
  if (!config) return NextResponse.json({ error: CAMPAIGN_ERROR.notConfigured }, { status: 503 });
  const form = await readForm(request);
  if (!form) return badRequest();

  try {
    let imageUrl = form.imageFrom === null ? null : await storedImageOf(form.imageFrom);
    if (form.image) {
      const kept = await keepPicture(form.image, config.appId);
      if (typeof kept !== 'string') return NextResponse.json({ problems: [kept] }, { status: 400 });
      imageUrl = kept;
    }
    const id = await saveDraft({ id: form.id, draft: form.draft, imageUrl, fixesId: form.fixesId });
    if (id === null) return NextResponse.json({ error: CAMPAIGN_ERROR.notADraft }, { status: 409 });
    return NextResponse.json({ id, imageUrl });
  } catch (error) {
    console.error('Admin WhatsApp draft save error:', describeError(error));
    return NextResponse.json({ error: SAVE_FAILED }, { status: 500 });
  }
}
