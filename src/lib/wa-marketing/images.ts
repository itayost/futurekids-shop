import { put } from '@vercel/blob';
import type { MessageImage } from '@/lib/whatsapp/template-api';

export const MAX_IMAGE_BYTES = 4_000_000;

const BLOB_FOLDER = 'wa-messages';
const JPEG_START = [0xff, 0xd8, 0xff];
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

type Env = Record<string, string | undefined>;

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return bytes.length >= prefix.length && prefix.every((value, index) => bytes[index] === value);
}

/** Decides the type by the file's first bytes, never by its name. */
export function readImage(bytes: Uint8Array): MessageImage | null {
  if (startsWith(bytes, JPEG_START)) return { bytes, mimeType: 'image/jpeg' };
  if (startsWith(bytes, PNG_START)) return { bytes, mimeType: 'image/png' };
  return null;
}

/** Images need the app id for Meta's upload and a Blob store to keep them. */
export function imagesEnabled(appId: string | null, env: Env = process.env): boolean {
  return Boolean(appId) && Boolean(env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID);
}

/** Returns the public address of the stored image. */
export async function storeImage(image: MessageImage, name: string): Promise<string> {
  const extension = image.mimeType === 'image/png' ? 'png' : 'jpg';
  const blob = await put(`${BLOB_FOLDER}/${name}.${extension}`, Buffer.from(image.bytes), {
    access: 'public',
    contentType: image.mimeType,
    addRandomSuffix: true,
  });
  return blob.url;
}
