import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({
  admin: true,
  db: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v),
}));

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
const STORED = 'https://blob.example.test/wa-messages/x.jpg';

function setEnv(env: Record<string, string>) {
  for (const key of ['WHATSAPP_', 'BLOB_'].flatMap((p) => Object.keys(process.env).filter((k) => k.startsWith(p)))) {
    vi.stubEnv(key, '');
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

const GOOD_BODY = 'היי «שם פרטי», יש ספר חדש';

/** Answers Meta's calls by address. */
function fakeMeta(overrides: { list?: () => Response; create?: () => Response } = {}) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.includes('/message_templates') && !url.includes('fields=') ) {
      return overrides.create ? overrides.create() : Response.json({ status: 'PENDING' });
    }
    if (url.includes('/message_templates')) return overrides.list ? overrides.list() : Response.json({ data: [] });
    if (url.includes('/uploads')) return Response.json({ id: 'upload:abc' });
    if (url.includes('upload:abc')) return Response.json({ h: '4::handle' });
    if (url === STORED) return new Response(JPEG);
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
    const post = (body: unknown) =>
      POST(
        new Request('http://localhost/api/admin/whatsapp/messages', {
          method: 'POST',
          body: typeof body === 'string' ? body : JSON.stringify(body),
        }),
      );
    const addDraft = async (body = GOOD_BODY, imageUrl: string | null = null) => {
      const rows = await sql`
        INSERT INTO wa_templates (name, title, body, uses_name, image_url, status)
        VALUES (${'wa_' + Math.random()}, 'ספר חדש', ${body}, true, ${imageUrl}, 'draft') RETURNING id`;
      return Number(rows[0].id);
    };

    it('is 401 without admin, and asks nobody', async () => {
      state.admin = false;
      const fetchMock = fakeMeta();
      expect((await post({ draftId: 1, revision: 1 })).status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('is 503 without configuration', async () => {
      setEnv({});
      const res = await post({ draftId: 1, revision: 1 });
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'הוואטסאפ עוד לא מוגדר באתר.' });
    });

    it.each(['plain', 'null', {}, { draftId: 1 }, { revision: 1 }, ...[0, -1, 1.5, '1'].flatMap((bad) => [{ draftId: bad, revision: 1 }, { draftId: 1, revision: bad }])])('is 400 for %j', async (body) => {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'הבקשה לא תקינה. רעננו את הדף ונסו שוב.' });
    });

    it.each(['true', 'false'])('sends a draft with a picture to Meta while WHATSAPP_DRY_RUN is %s', async (dryRun) => {
      setEnv({ ...ENV, WHATSAPP_DRY_RUN: dryRun });
      const fetchMock = fakeMeta();
      const id = await addDraft(GOOD_BODY, STORED);
      const res = await post({ draftId: id, revision: 1 });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(fetchMock.mock.calls.map(([url]) => url)).toContain(STORED);
      expect(await sql`SELECT id, status, image_url FROM wa_templates`).toEqual([{ id, status: 'pending', image_url: STORED }]);
    });

    it('is 400 with the problems for a bad draft, and sends nothing', async () => {
      const fetchMock = fakeMeta();
      const res = await post({ draftId: await addDraft(''), revision: 1 });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ problems: [{ field: 'body', text: 'צריך לכתוב את ההודעה.' }] });
      expect(fetchMock.mock.calls.filter(([url]) => !String(url).includes('fields='))).toEqual([]);
    });

    it('is 409 for a message that is no longer a draft', async () => {
      fakeMeta();
      const res = await post({ draftId: 999, revision: 1 });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'ההודעה הזאת כבר נשלחה לאישור, נמחקה, או השתנתה במסך אחר.' });
    });

    it('is 409 when the draft is not the one she sees any more', async () => {
      const fetchMock = fakeMeta();
      const id = await addDraft();
      await sql`UPDATE wa_templates SET revision = 2`;
      expect((await post({ draftId: id, revision: 1 })).status).toBe(409);
      expect(fetchMock.mock.calls.filter(([url]) => !String(url).includes('fields='))).toEqual([]);
    });

    it('answers 502 with the reason when Meta refuses', async () => {
      fakeMeta({
        create: () => Response.json({ error: { code: 100, message: 'bad', error_user_msg: 'הטקסט מפר את המדיניות' } }, { status: 400 }),
      });
      const res = await post({ draftId: await addDraft(), revision: 1 });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ metaError: 'הטקסט מפר את המדיניות' });
      expect(await sql`SELECT status FROM wa_templates`).toEqual([{ status: 'draft' }]);
    });

    it('answers 500 with a Hebrew error when the database fails', async () => {
      fakeMeta();
      const real = state.db!;
      state.db = { ...real, sql: () => Promise.reject(new Error('db down')) } as unknown as typeof real;
      try {
        const res = await post({ draftId: 1, revision: 1 });
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: 'לא ברור אם ההודעה נשלחה לאישור. כדאי לבדוק ברשימת ההודעות.' });
      } finally {
        state.db = real;
      }
    });
  });
});
