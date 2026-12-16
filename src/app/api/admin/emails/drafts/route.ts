import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { LIMITS } from '@/lib/email-campaigns/content';
import { loadEmail, saveEmailDraft } from '@/lib/email-campaigns/drafts';
import type { EmailContent, EmailProblem } from '@/lib/email-campaigns/types';
import { parsePositiveId } from '@/lib/wa-marketing/campaign-api';
import { readImage, storeImage } from '@/lib/wa-marketing/images';

export const maxDuration = 60;

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_FOLDER = 'email-images';
/** Room for a text that is still too long: the owner shortens it, the server never cuts it. */
const OVERSHOOT = 4;

const TEXT = {
  badRequest: 'בקשה לא תקינה.',
  changed: 'המייל כבר נשלח, נמחק או השתנה במסך אחר. כדאי לרענן את העמוד.',
  saveFailed: 'שגיאה בשמירת הטיוטה',
} as const;

const PROBLEM = {
  imageTooBig: { field: 'imageUrl', text: 'התמונה גדולה מדי: עד 2MB.' },
  imageType: { field: 'imageUrl', text: 'התמונה צריכה להיות JPG או PNG.' },
  imageNotStored: { field: 'imageUrl', text: 'לא הצלחנו לשמור את התמונה. נסו שוב.' },
} as const satisfies Record<string, EmailProblem>;

type TextContent = Omit<EmailContent, 'imageUrl'>;
const TEXT_FIELDS = Object.keys(LIMITS) as Array<keyof TextContent>;

/** A random id the screen made for itself. */
const EDITOR = /^[\w-]{1,64}$/;

interface DraftForm {
  id: number | null;
  /** Which text of the draft the screen has seen. Only a new draft is without it. */
  revision: number | null;
  editor: string;
  text: TextContent;
  image: File | null;
  keepImage: boolean;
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
  const field = (key: string): string => {
    const value = form.get(key);
    return typeof value === 'string' ? value : '';
  };

  const id = optionalId(field('id'));
  const revision = optionalId(field('revision'));
  const editor = field('editor');
  if (id === undefined || revision === undefined || !EDITOR.test(editor)) return null;
  if (id !== null && revision === null) return null;

  const text = Object.fromEntries(TEXT_FIELDS.map((key) => [key, field(key)])) as TextContent;
  if (TEXT_FIELDS.some((key) => text[key].length > LIMITS[key] * OVERSHOOT)) return null;

  const file = form.get('image');
  return {
    id,
    revision,
    editor,
    text,
    image: file instanceof File && file.size > 0 ? file : null,
    keepImage: field('keepImage') === '1',
  };
}

const blobConfigured = (): boolean => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

/** Stores a picture the owner just chose. Its address, or what is wrong with it. */
async function keepPicture(file: File): Promise<string | EmailProblem> {
  if (file.size > MAX_IMAGE_BYTES) return PROBLEM.imageTooBig;
  const image = readImage(new Uint8Array(await file.arrayBuffer()));
  if (!image) return PROBLEM.imageType;
  if (!blobConfigured()) return PROBLEM.imageNotStored;
  try {
    return await storeImage(image, `email-${Date.now()}`, IMAGE_FOLDER);
  } catch (error) {
    console.error('Email image storage failed:', describeError(error));
    return PROBLEM.imageNotStored;
  }
}

/**
 * Keeps an email while it is being written. A new picture comes as a file once;
 * after that the form says keepImage and the address is read from our own table.
 * A picture that cannot be kept never costs the words: they are saved with the
 * stored picture, and the problem is told next to the answer.
 */
export async function POST(request: Request) {
  if (!(await isAdmin())) return unauthorized();

  const form = await readForm(request);
  if (!form) return NextResponse.json({ error: TEXT.badRequest }, { status: 400 });

  try {
    const stored = form.id === null ? null : ((await loadEmail(form.id))?.content.imageUrl ?? null);
    let imageUrl = form.keepImage ? stored : null;
    let imageProblem: EmailProblem | undefined;
    if (form.image) {
      const kept = await keepPicture(form.image);
      if (typeof kept === 'string') {
        imageUrl = kept;
      } else {
        imageProblem = kept;
        imageUrl = stored;
      }
    }

    const saved = await saveEmailDraft({
      id: form.id,
      revision: form.revision,
      editor: form.editor,
      content: { ...form.text, imageUrl },
    });
    if (!saved) return NextResponse.json({ error: TEXT.changed }, { status: 409 });
    return NextResponse.json(imageProblem ? { ...saved, imageProblem } : saved);
  } catch (error) {
    console.error('Admin email draft save error:', describeError(error));
    return NextResponse.json({ error: TEXT.saveFailed }, { status: 500 });
  }
}
