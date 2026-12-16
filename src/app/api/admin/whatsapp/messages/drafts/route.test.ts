import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({
  admin: true,
  db: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
  blobPut: vi.fn(),
}));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v),
}));
vi.mock('@vercel/blob', () => ({ put: state.blobPut }));

import { PUT } from './route';

const ENV = {
  WHATSAPP_PHONE_NUMBER_ID: '555',
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify',
  WHATSAPP_ACCESS_TOKEN: 'static-token-secret',
  WHATSAPP_WABA_ID: 'waba-1',
  WHATSAPP_APP_ID: 'app-1',
  BLOB_READ_WRITE_TOKEN: 'blob-token',
};
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const STORED = 'https://blob.example.test/wa-messages/x.jpg';
const FIELDS = { editor: 'screen-of-the-phone', title: 'ספר חדש', body: 'היי', buttonLabel: '', buttonUrl: '' };
const jpeg = () => new File([JPEG], 'a.jpg', { type: 'image/jpeg' });

function setEnv(env: Record<string, string>) {
  for (const key of ['WHATSAPP_', 'BLOB_'].flatMap((p) => Object.keys(process.env).filter((k) => k.startsWith(p)))) {
    vi.stubEnv(key, '');
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

function put(fields: Record<string, string | File>) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...FIELDS, ...fields })) form.set(key, value);
  return PUT(new Request('http://localhost/api/admin/whatsapp/messages/drafts', { method: 'PUT', body: form }));
}

describe('PUT /api/admin/whatsapp/messages/drafts', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    state.db = await createTestDb();
  });
  beforeEach(async () => {
    state.admin = true;
    state.blobPut.mockReset().mockResolvedValue({ url: STORED });
    vi.unstubAllEnvs();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setEnv(ENV);
    await state.db!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v);
  const rows = () => sql`SELECT id, title, image_url, status FROM wa_templates ORDER BY id`;

  it('is for the admin only', async () => {
    state.admin = false;
    expect((await put({ image: jpeg() })).status).toBe(401);
    expect(state.blobPut).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });

  it('is 503 without configuration', async () => {
    setEnv({});
    expect((await put({})).status).toBe(503);
  });

  it('keeps a new draft and gives its id; the next save writes over it', async () => {
    const res = await put({});
    expect(res.status).toBe(200);
    const { id, revision, imageUrl } = await res.json();
    expect({ revision, imageUrl }).toEqual({ revision: 1, imageUrl: null });

    const next = await put({ id: String(id), revision: '1', title: 'שם אחר' });
    expect(await next.json()).toEqual({ id, revision: 2, imageUrl: null });
    expect(await rows()).toEqual([{ id, title: 'שם אחר', image_url: null, status: 'draft' }]);
  });

  it('keeps a new picture once, and the next saves point to it', async () => {
    const { id, imageUrl } = await (await put({ image: jpeg() })).json();
    expect(imageUrl).toBe(STORED);
    const again = await put({ id: String(id), revision: '1', imageFrom: String(id) });
    expect(await again.json()).toEqual({ id, revision: 2, imageUrl: STORED });
    expect(state.blobPut).toHaveBeenCalledTimes(1);
    // Without either, the picture was taken off.
    expect(await (await put({ id: String(id), revision: '2' })).json()).toEqual({ id, revision: 3, imageUrl: null });
  });

  it('a copy takes the picture of the message it came from, and remembers what it fixes', async () => {
    const { id } = await (await put({ image: jpeg() })).json();
    const copy = await (await put({ editor: 'screen-of-the-copy', imageFrom: String(id), fixesId: String(id) })).json();
    expect(copy).toEqual({ id: expect.any(Number), revision: 1, imageUrl: STORED });
    expect(await sql`SELECT fixes_id FROM wa_templates WHERE id = ${copy.id}`).toEqual([{ fixes_id: id }]);
  });

  it('is 409 for a message that is no longer a draft', async () => {
    const { id } = await (await put({})).json();
    await sql`UPDATE wa_templates SET status = 'pending'`;
    const res = await put({ id: String(id), revision: '1', title: 'שם אחר' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'ההודעה הזאת כבר נשלחה לאישור, נמחקה, או השתנתה במסך אחר.' });
  });

  it('is 409 when another screen changed the draft meanwhile, and keeps what that one wrote', async () => {
    const { id } = await (await put({})).json();
    await put({ id: String(id), revision: '1', editor: 'screen-of-the-computer', title: 'מהמחשב' });
    expect((await put({ id: String(id), revision: '1', title: 'מהטלפון' })).status).toBe(409);
    expect(await rows()).toMatchObject([{ title: 'מהמחשב' }]);
  });

  it('says so when the picture went with its message, and keeps nothing without it', async () => {
    const { id } = await (await put({ image: jpeg() })).json();
    await sql`DELETE FROM wa_templates`;
    const res = await put({ editor: 'screen-of-the-copy', imageFrom: String(id) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ problems: [{ field: 'image', text: 'התמונה כבר לא שמורה. אפשר לבחור אותה שוב.' }] });
    expect(await rows()).toEqual([]);
  });

  it.each([
    ['id', '0'],
    ['id', 'abc'],
    ['imageFrom', '1.5'],
    ['fixesId', '-1'],
    ['revision', '0'],
    ['editor', ''],
    ['editor', 'a b'],
    ['editor', 'x'.repeat(65)],
    ['title', 'א'.repeat(301)],
    ['body', 'א'.repeat(10_001)],
    ['buttonLabel', 'א'.repeat(301)],
    ['buttonUrl', 'א'.repeat(4_001)],
  ])('is 400 for a bad %s', async (key, value) => {
    expect((await put({ [key]: value })).status).toBe(400);
    expect(await rows()).toEqual([]);
  });

  it('is 400 for a known draft without the revision it was read at', async () => {
    const { id } = await (await put({})).json();
    expect((await put({ id: String(id) })).status).toBe(400);
  });

  it('is 400 for a body that is not a form', async () => {
    const res = await PUT(new Request('http://localhost/x', { method: 'PUT', body: 'plain' }));
    expect(res.status).toBe(400);
  });

  it('refuses a GIF renamed .jpg, a picture over 4MB, and any picture while pictures are off', async () => {
    const problem = async (res: Response) => {
      expect(res.status).toBe(400);
      return (await res.json()).problems;
    };
    expect(await problem(await put({ image: new File([GIF], 'a.jpg', { type: 'image/jpeg' }) }))).toEqual([
      { field: 'image', text: 'התמונה צריכה להיות JPG או PNG.' },
    ]);
    const big = new Uint8Array(4_000_001);
    big.set(JPEG);
    expect(await problem(await put({ image: new File([big], 'a.jpg') }))).toEqual([
      { field: 'image', text: 'התמונה גדולה מדי: עד 4MB.' },
    ]);
    setEnv({ ...ENV, WHATSAPP_APP_ID: '' });
    expect(await problem(await put({ image: jpeg() }))).toEqual([{ field: 'image', text: 'אי אפשר לצרף תמונה כרגע.' }]);
    expect(state.blobPut).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });

  it('keeps nothing and says so when the picture cannot be stored', async () => {
    state.blobPut.mockRejectedValue(new Error('blob down'));
    const res = await put({ image: jpeg() });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ problems: [{ field: 'image', text: 'לא הצלחנו לשמור את התמונה. נסו שוב.' }] });
    expect(console.error).toHaveBeenCalledWith('WhatsApp image storage failed:', 'blob down');
  });

  it('answers 500 with a Hebrew error when the database fails', async () => {
    const real = state.db!;
    state.db = { ...real, sql: () => Promise.reject(new Error('db down')) } as unknown as typeof real;
    try {
      const res = await put({});
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'שגיאה בשמירת הטיוטה' });
    } finally {
      state.db = real;
    }
  });
});
