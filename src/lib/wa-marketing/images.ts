import { put } from '@vercel/blob';
import type { MessageImage } from '@/lib/whatsapp/template-api';

const BLOB_FOLDER = 'wa-messages';
const JPEG_START = [0xff, 0xd8, 0xff];
const LOAD_TIMEOUT_MS = 10_000;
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
export async function storeImage(image: MessageImage, name: string, folder: string = BLOB_FOLDER): Promise<string> {
  const extension = image.mimeType === 'image/png' ? 'png' : 'jpg';
  const blob = await put(`${folder}/${name}.${extension}`, Buffer.from(image.bytes), {
    access: 'public',
    contentType: image.mimeType,
    addRandomSuffix: true,
  });
  return blob.url;
}

/** Reads a picture we stored back, to give it to Meta again. `url` comes from our own table only. */
export async function loadStoredImage(url: string): Promise<MessageImage> {
  const response = await fetch(url, { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`stored image answered ${response.status}`);
  const image = readImage(new Uint8Array(await response.arrayBuffer()));
  if (!image) throw new Error('stored image is not a JPEG or PNG');
  return image;
}
