import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const blob = vi.hoisted(() => ({ put: vi.fn() }));
vi.mock('@vercel/blob', () => ({ put: blob.put }));

import { MAX_IMAGE_BYTES } from './compose';
import { imagesEnabled, loadStoredImage, readImage, storeImage } from './images';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

describe('readImage', () => {
  it('recognises JPEG and PNG by their first bytes', () => {
    expect(readImage(JPEG)?.mimeType).toBe('image/jpeg');
    expect(readImage(PNG)?.mimeType).toBe('image/png');
  });

  it('rejects anything else, short input and empty input', () => {
    expect(readImage(GIF)).toBeNull();
    expect(readImage(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(readImage(new Uint8Array())).toBeNull();
  });

  it('keeps the limit at 4,000,000 bytes', () => {
    expect(MAX_IMAGE_BYTES).toBe(4_000_000);
  });
});

describe('imagesEnabled', () => {
  it('needs the app id and a Blob store', () => {
    expect(imagesEnabled('app', { BLOB_READ_WRITE_TOKEN: 't' })).toBe(true);
    expect(imagesEnabled('app', { BLOB_STORE_ID: 's' })).toBe(true);
    expect(imagesEnabled(null, { BLOB_READ_WRITE_TOKEN: 't' })).toBe(false);
    expect(imagesEnabled('app', {})).toBe(false);
    expect(imagesEnabled('app', { BLOB_READ_WRITE_TOKEN: '' })).toBe(false);
  });
});

describe('storeImage', () => {
  beforeEach(() => blob.put.mockReset());

  it('stores under wa-messages/ as a public blob with a random suffix and returns its url', async () => {
    blob.put.mockResolvedValue({ url: 'https://blob.example.test/wa-messages/x-abc.png' });
    const url = await storeImage({ bytes: PNG, mimeType: 'image/png' }, 'wa_20261220_k3x9ab');

    expect(url).toBe('https://blob.example.test/wa-messages/x-abc.png');
    const [pathname, body, options] = blob.put.mock.calls[0];
    expect(pathname).toBe('wa-messages/wa_20261220_k3x9ab.png');
    expect(Buffer.from(body)).toEqual(Buffer.from(PNG));
    expect(options).toEqual({ access: 'public', contentType: 'image/png', addRandomSuffix: true });
  });

  it('uses .jpg for a JPEG', async () => {
    blob.put.mockResolvedValue({ url: 'u' });
    await storeImage({ bytes: JPEG, mimeType: 'image/jpeg' }, 'n');
    expect(blob.put.mock.calls[0][0]).toBe('wa-messages/n.jpg');
  });
});

describe('loadStoredImage', () => {
  const URL_ = 'https://blob.example.test/wa-messages/x.jpg';
  afterEach(() => vi.unstubAllGlobals());
  const answer = (response: () => Response) => {
    const fetchMock = vi.fn(async () => response());
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('reads a stored picture back, by its first bytes', async () => {
    const fetchMock = answer(() => new Response(JPEG, { headers: { 'content-type': 'text/plain' } }));
    expect(await loadStoredImage(URL_)).toEqual({ bytes: JPEG, mimeType: 'image/jpeg' });
    expect(fetchMock).toHaveBeenCalledWith(URL_, { signal: expect.any(AbortSignal) });
  });

  it.each([
    ['is gone', () => new Response('', { status: 404 })],
    ['is not a picture', () => new Response(GIF)],
  ])('throws when it %s', async (_name, response) => {
    answer(response);
    await expect(loadStoredImage(URL_)).rejects.toThrow('stored image');
  });
});
