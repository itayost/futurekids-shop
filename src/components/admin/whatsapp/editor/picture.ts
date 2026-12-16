import { MAX_IMAGE_BYTES } from '@/lib/wa-marketing/compose';

const TEXT = {
  big: 'התמונה גדולה מדי: עד 4MB.',
  type: 'התמונה צריכה להיות JPG או PNG.',
} as const;

const TYPES = ['image/jpeg', 'image/png'];
export const PICTURE_TYPES = TYPES.join(',');

// WhatsApp shows a picture no wider than this.
const MAX_SIDE = 1600;
const JPEG_QUALITY = 0.85;

// A photo straight from a phone is often too big to send, and its owner has no
// way to make it smaller.
async function shrink(file: File): Promise<File> {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', JPEG_QUALITY));
  return blob ? new File([blob], 'picture.jpg', { type: 'image/jpeg' }) : file;
}

/** How big a picture may be, and what is said when it cannot be made smaller. */
export interface PictureLimit {
  maxBytes: number;
  tooBigText: string;
}

// WhatsApp's.
const DEFAULT_LIMIT: PictureLimit = { maxBytes: MAX_IMAGE_BYTES, tooBigText: TEXT.big };

/** The picture ready to go up, or what is wrong with it. */
export async function readyPicture(file: File, { maxBytes, tooBigText }: PictureLimit = DEFAULT_LIMIT): Promise<File | string> {
  if (!TYPES.includes(file.type)) return TEXT.type;
  if (file.size <= maxBytes) return file;
  try {
    const smaller = await shrink(file);
    return smaller.size <= maxBytes ? smaller : tooBigText;
  } catch (error) {
    console.error('The picture could not be made smaller:', error);
    return tooBigText;
  }
}
