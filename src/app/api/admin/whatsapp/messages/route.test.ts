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

import { GET, POST } from './route';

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

function setEnv(env: Record<string, string>) {
  for (const key of ['WHATSAPP_', 'BLOB_'].flatMap((p) => Object.keys(process.env).filter((k) => k.startsWith(p)))) {
    vi.stubEnv(key, '');
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

function formRequest(fields: Record<string, string | File>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return new Request('http://localhost/api/admin/whatsapp/messages', { method: 'POST', body: form });
}

const GOOD = { title: 'ספר חדש', body: 'היי «שם פרטי», יש ספר חדש', buttonLabel: '', buttonUrl: '' };

/** Answers Meta's calls by address. */
function fakeMeta(overrides: { list?: () => Response; create?: () => Response } = {}) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.includes('/message_templates') && !url.includes('fields=') ) {
      return overrides.create ? overrides.create() : Response.json({ status: 'PENDING' });
    }
    if (url.includes('/message_templates')) return overrides.list ? overrides.list() : Response.json({ data: [] });
    if (url.includes('/uploads')) return Response.json({ id: 'upload:abc' });
    if (url.includes('upload:abc')) return Response.json({ h: '4::handle' });
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('admin WhatsApp messages route', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    state.db = await createTestDb();
  });
  beforeEach(async () => {
    state.admin = true;
    state.blobPut.mockReset().mockResolvedValue({ url: 'https://blob.example.test/wa-messages/x.jpg' });
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setEnv(ENV);
    await state.db!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v);

  describe('GET', () => {
    it('is 401 without admin, and asks nobody', async () => {
      state.admin = false;
      const fetchMock = fakeMeta();
      expect((await GET()).status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('does not read an unreadable answer as an empty list: statuses stay and refreshed is false', async () => {
      await sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES ('wa_1', 't', 'b', false, 'approved')`;
      fakeMeta({ list: () => Response.json({ weird: true }) });
      const body = await (await GET()).json();
      expect(body).toMatchObject({ refreshed: false, messages: [{ name: 'wa_1', status: 'approved' }] });
    });

    it('answers 500 with a Hebrew error, and logs it, when the database fails', async () => {
      fakeMeta();
      const real = state.db!;
      state.db = { ...real, sql: () => Promise.reject(new Error('db down')) } as unknown as typeof real;
      try {
        const res = await GET();
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: 'שגיאה בטעינת ההודעות' });
      } finally {
        state.db = real;
      }
      expect(console.error).toHaveBeenCalledWith('Admin WhatsApp messages list error:', 'db down');
    });

    it('refreshes from Meta and lists the stored messages', async () => {
      await sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES ('wa_1', 't', 'b', false, 'pending')`;
      fakeMeta({ list: () => Response.json({ data: [{ name: 'wa_1', language: 'he', status: 'APPROVED' }] }) });
      const body = await (await GET()).json();
      expect(body).toMatchObject({ refreshed: true, imagesEnabled: true, messages: [{ name: 'wa_1', status: 'approved' }] });
    });

    it('shows the stored list with refreshed false when Meta is down', async () => {
      await sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES ('wa_1', 't', 'b', false, 'pending')`;
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
      const res = await GET();
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ refreshed: false, messages: [{ name: 'wa_1', status: 'pending' }] });
    });

    it('shows the stored list without any configuration, with images off', async () => {
      setEnv({});
      const body = await (await GET()).json();
      expect(body).toMatchObject({ refreshed: false, imagesEnabled: false, messages: [] });
    });
  });

  describe('POST', () => {
    it('is 401 without admin, and asks nobody', async () => {
      state.admin = false;
      const fetchMock = fakeMeta();
      expect((await POST(formRequest(GOOD))).status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('is 503 without configuration', async () => {
      setEnv({});
      const res = await POST(formRequest(GOOD));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'הוואטסאפ עוד לא מוגדר באתר.' });
    });

    it('is 400 for a body that is not a form', async () => {
      const res = await POST(new Request('http://localhost/x', { method: 'POST', body: 'plain', headers: { 'content-type': 'text/plain' } }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'הבקשה לא תקינה. רעננו את הדף ונסו שוב.' });
    });

    it('answers 500 with a Hebrew error when the database fails', async () => {
      fakeMeta();
      const real = state.db!;
      state.db = { ...real, sql: () => Promise.reject(new Error('db down')) } as unknown as typeof real;
      try {
        const res = await POST(formRequest(GOOD));
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: 'שגיאה בשליחת ההודעה. נסו שוב.' });
      } finally {
        state.db = real;
      }
    });

    it('is 400 with the problems for a bad draft, and sends nothing', async () => {
      const fetchMock = fakeMeta();
      const res = await POST(formRequest({ ...GOOD, body: '' }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ problems: [{ field: 'body', text: 'צריך לכתוב את ההודעה.' }] });
      expect(fetchMock.mock.calls.filter(([url]) => !String(url).includes('fields='))).toEqual([]);
    });

    it('is 400 for a replacesId that is not a positive integer', async () => {
      fakeMeta();
      for (const bad of ['0', '-1', '1.5', 'abc', '1e3', '99999999999999999999']) {
        const res = await POST(formRequest({ ...GOOD, replacesId: bad }));
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: 'הבקשה לא תקינה. רעננו את הדף ונסו שוב.' });
      }
      expect(await sql`SELECT id FROM wa_templates`).toEqual([]);
    });

    it('rejects a GIF renamed .jpg', async () => {
      fakeMeta();
      const res = await POST(formRequest({ ...GOOD, image: new File([GIF], 'a.jpg', { type: 'image/jpeg' }) }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ problems: [{ field: 'image', text: 'התמונה צריכה להיות JPG או PNG.' }] });
    });

    it('rejects an image over 4MB', async () => {
      fakeMeta();
      const big = new Uint8Array(4_000_001);
      big.set(JPEG);
      const res = await POST(formRequest({ ...GOOD, image: new File([big], 'a.jpg', { type: 'image/jpeg' }) }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ problems: [{ field: 'image', text: 'התמונה גדולה מדי: עד 4MB.' }] });
    });

    it('rejects an image while images are off', async () => {
      setEnv({ ...ENV, WHATSAPP_APP_ID: '' });
      fakeMeta();
      const res = await POST(formRequest({ ...GOOD, image: new File([JPEG], 'a.jpg', { type: 'image/jpeg' }) }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ problems: [{ field: 'image', text: 'אי אפשר לצרף תמונה כרגע.' }] });
    });

    it('answers 201 for a message with an image while WHATSAPP_DRY_RUN is true', async () => {
      setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'true' });
      fakeMeta();
      const res = await POST(formRequest({ ...GOOD, image: new File([JPEG], 'a.jpg', { type: 'image/jpeg' }) }));
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ id: expect.any(Number) });
      expect(await sql`SELECT status, image_url FROM wa_templates`).toEqual([
        { status: 'pending', image_url: 'https://blob.example.test/wa-messages/x.jpg' },
      ]);
    });

    it('answers 201 for a message with an image while WHATSAPP_DRY_RUN is false', async () => {
      setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'false' });
      fakeMeta();
      const res = await POST(formRequest({ ...GOOD, image: new File([JPEG], 'a.jpg', { type: 'image/jpeg' }) }));
      expect(res.status).toBe(201);
    });

    it('answers 201 without an image and removes the draft it replaces', async () => {
      await sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES ('wa_old', 't', 'b', false, 'draft')`;
      fakeMeta();
      const res = await POST(formRequest({ ...GOOD, replacesId: '1' }));
      expect(res.status).toBe(201);
      expect(await sql`SELECT name FROM wa_templates`).toHaveLength(1);
      expect(await sql`SELECT id FROM wa_templates WHERE name = 'wa_old'`).toEqual([]);
    });

    it('answers 502 with the reason when Meta refuses', async () => {
      fakeMeta({
        create: () => Response.json({ error: { code: 100, message: 'bad', error_user_msg: 'הטקסט מפר את המדיניות' } }, { status: 400 }),
      });
      const res = await POST(formRequest(GOOD));
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ metaError: 'הטקסט מפר את המדיניות' });
      expect(await sql`SELECT status FROM wa_templates`).toEqual([{ status: 'draft' }]);
    });

    it('answers 400 and logs once when our storage fails', async () => {
      state.blobPut.mockRejectedValue(new Error('blob down'));
      fakeMeta();
      const res = await POST(formRequest({ ...GOOD, image: new File([JPEG], 'a.jpg', { type: 'image/jpeg' }) }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ problems: [{ field: 'image', text: 'לא הצלחנו לשמור את התמונה. נסו שוב.' }] });
      expect(console.error).toHaveBeenCalledWith('WhatsApp image storage failed:', 'blob down');
      expect(await sql`SELECT id FROM wa_templates`).toEqual([]);
    });
  });
});
