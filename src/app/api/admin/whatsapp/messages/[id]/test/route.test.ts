import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({
  admin: true,
  db: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
  quiet: false,
}));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v),
}));
vi.mock('@/lib/quiet-hours', () => ({ isWhatsAppQuietHours: () => state.quiet }));

import { POST } from './route';
import { POPUP_PHONE_ERROR } from '@/lib/whatsapp/consent-text';

const ENV = {
  WHATSAPP_PHONE_NUMBER_ID: '555',
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify',
  WHATSAPP_ACCESS_TOKEN: 'static-token-secret',
  WHATSAPP_WABA_ID: 'waba-1',
};
const PHONE = '+972501234567';
const NOT_LISTED = 'המספר הזה לא רשום לוואטסאפ. קודם מצטרפים באתר, כמו כל לקוח.';

function setEnv(env: Record<string, string>) {
  for (const key of Object.keys(process.env).filter((k) => k.startsWith('WHATSAPP_') || k.startsWith('CAMPAIGN_'))) {
    vi.stubEnv(key, '');
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

function call(id: string, body: unknown) {
  const request = new Request(`http://localhost/api/admin/whatsapp/messages/${id}/test`, {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
  return POST(request, { params: Promise.resolve({ id }) });
}

/** Meta accepts the message, or refuses it with a code. */
function fakeMeta(refusal?: { status: number; code: number }) {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    refusal
      ? Response.json({ error: { code: refusal.code, message: 'secret detail' } }, { status: refusal.status })
      : Response.json({ messages: [{ id: 'wamid.1' }] }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function sentBodies(fetchMock: ReturnType<typeof fakeMeta>) {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    body: JSON.parse(String(init?.body)),
    headers: init?.headers as Record<string, string>,
  }));
}

describe('admin WhatsApp test send route', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    state.db = await createTestDb();
  });
  beforeEach(async () => {
    state.admin = true;
    state.quiet = false;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'false' });
    await state.db!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v);

  async function seedMessage(over: { status?: string; usesName?: boolean; imageUrl?: string | null } = {}) {
    const rows = await sql`
      INSERT INTO wa_templates (name, title, body, uses_name, image_url, status)
      VALUES ('wa_1', 'ספר חדש', 'b', ${over.usesName ?? true}, ${over.imageUrl ?? null}, ${over.status ?? 'approved'})
      RETURNING id`;
    return String(rows[0].id);
  }
  async function seedSubscriber(phone = PHONE, firstName = 'דנה') {
    await sql`INSERT INTO wa_subscribers (phone, first_name, email, consent_text)
      VALUES (${phone}, ${firstName}, 'a@example.test', 'c')`;
  }

  it('is 401 without admin and sends nothing', async () => {
    state.admin = false;
    const meta = fakeMeta();
    const res = await call(await seedMessage(), { phone: PHONE });
    expect(res.status).toBe(401);
    expect(meta).not.toHaveBeenCalled();
  });

  it('is 400 for a body that is not usable, with the popup text for a bad phone', async () => {
    const id = await seedMessage();
    const meta = fakeMeta();
    const bad = await call(id, { phone: '12345' });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: POPUP_PHONE_ERROR });
    expect((await call(id, 'not json')).status).toBe(400);
    expect((await call(id, { phone: 5 })).status).toBe(400);
    expect((await call('abc', { phone: PHONE })).status).toBe(400);
    expect(meta).not.toHaveBeenCalled();
  });

  it('is 503 when WhatsApp is not configured', async () => {
    setEnv({});
    const res = await call(await seedMessage(), { phone: PHONE });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'הוואטסאפ עוד לא מוגדר באתר.' });
  });

  it('is 409 for a message that is missing or not approved', async () => {
    await seedSubscriber();
    const meta = fakeMeta();
    const expected = { error: 'אפשר לשלוח רק הודעה ש-Meta אישרה.' };
    for (const status of ['draft', 'pending', 'rejected', 'unavailable']) {
      await state.db!.clear();
      await seedSubscriber();
      const res = await call(await seedMessage({ status }), { phone: PHONE });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual(expected);
    }
    const missing = await call('999', { phone: PHONE });
    expect(missing.status).toBe(409);
    expect(await missing.json()).toEqual(expected);
    expect(meta).not.toHaveBeenCalled();
  });

  it('is 409 with one text for a number that is not on the list or has opted out', async () => {
    const id = await seedMessage();
    const meta = fakeMeta();
    const stranger = await call(id, { phone: PHONE });
    expect(stranger.status).toBe(409);
    expect(await stranger.json()).toEqual({ error: NOT_LISTED });

    await seedSubscriber();
    await sql`INSERT INTO wa_opt_outs (phone, reason, raw_message) VALUES (${PHONE}, 'keyword', 'הסר')`;
    const removed = await call(id, { phone: '0501234567' });
    expect(removed.status).toBe(409);
    expect(await removed.json()).toEqual({ error: NOT_LISTED });
    expect(meta).not.toHaveBeenCalled();
  });

  it('is 409 in quiet hours, checked with a fresh time', async () => {
    await seedSubscriber();
    const id = await seedMessage();
    const meta = fakeMeta();
    state.quiet = true;
    const res = await call(id, { phone: PHONE });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'עכשיו שעות שקט, אז אי אפשר לשלוח גם בדיקה. אפשר לנסות שוב כשהן ייגמרו.' });
    expect(meta).not.toHaveBeenCalled();
  });

  describe('the dry run setting reaches the decision', () => {
    it.each([['true'], ['TRUE'], ['0'], ['no'], ['False'], ['false '], [''], ['yes']])(
      'sends nothing and asks for no token when the value is %j',
      async (value) => {
        setEnv({ ...ENV, WHATSAPP_DRY_RUN: value });
        await seedSubscriber();
        const meta = fakeMeta();
        const res = await call(await seedMessage(), { phone: '0501234567' });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ sent: false });
        expect(meta).not.toHaveBeenCalled();
      },
    );

    it('sends nothing when the value is not set at all, and logs only the masked number', async () => {
      setEnv(ENV);
      await seedSubscriber();
      const meta = fakeMeta();
      const logs = vi.spyOn(console, 'info');
      const res = await call(await seedMessage(), { phone: PHONE });
      expect(await res.json()).toEqual({ sent: false });
      expect(meta).not.toHaveBeenCalled();
      const text = logs.mock.calls.flat().join(' ');
      expect(text).toContain('+97250***567');
      expect(text).not.toContain(PHONE);
    });

    it('needs no token in dry run', async () => {
      setEnv({ ...ENV, WHATSAPP_ACCESS_TOKEN: '', WHATSAPP_HUB_URL: 'https://hub.example.test', WHATSAPP_HUB_API_KEY: 'k', WHATSAPP_DRY_RUN: 'true' });
      await seedSubscriber();
      const meta = fakeMeta();
      const res = await call(await seedMessage(), { phone: PHONE });
      expect(await res.json()).toEqual({ sent: false });
      expect(meta).not.toHaveBeenCalled();
    });

    it('sends exactly one message to the number id only when the value is false', async () => {
      await seedSubscriber();
      const meta = fakeMeta();
      const res = await call(await seedMessage(), { phone: '050-123-4567' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ sent: true });
      const calls = sentBodies(meta);
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toContain('/555/messages');
      expect(calls[0].body.to).toBe(PHONE);
    });
  });

  it('sends the same template, name and image a campaign would', async () => {
    await seedSubscriber(PHONE, 'דנה');
    const meta = fakeMeta();
    const id = await seedMessage({ usesName: true, imageUrl: 'https://img.example.test/a.jpg' });
    await call(id, { phone: PHONE });
    const { body } = sentBodies(meta)[0];
    expect(body.template.name).toBe('wa_1');
    expect(body.template.language.code).toBe('he');
    expect(body.template.components).toEqual([
      { type: 'header', parameters: [{ type: 'image', image: { link: 'https://img.example.test/a.jpg' } }] },
      { type: 'body', parameters: [{ type: 'text', text: 'דנה' }] },
    ]);
  });

  it('sends no name and no image when the message has neither', async () => {
    await seedSubscriber();
    const meta = fakeMeta();
    await call(await seedMessage({ usesName: false }), { phone: PHONE });
    expect(sentBodies(meta)[0].body.template.components).toBeUndefined();
  });

  it('writes nothing to the campaign tables', async () => {
    await seedSubscriber();
    fakeMeta();
    await call(await seedMessage(), { phone: PHONE });
    expect(Number((await sql`SELECT count(*) AS n FROM campaigns`)[0].n)).toBe(0);
    expect(Number((await sql`SELECT count(*) AS n FROM campaign_recipients`)[0].n)).toBe(0);
  });

  describe('when Meta refuses', () => {
    async function refused(status: number, code: number) {
      await seedSubscriber();
      fakeMeta({ status, code });
      return call(await seedMessage(), { phone: PHONE });
    }

    it('gives the pause text for an account failure, without the raw error', async () => {
      const res = await refused(400, 131042);
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body).toEqual({ error: 'Meta לא קיבלה את התשלום: צריך אמצעי תשלום תקין בחשבון הוואטסאפ.' });
      expect(JSON.stringify(body)).not.toContain('secret detail');
    });

    it('says the number was not reached for a recipient failure', async () => {
      const res = await refused(400, 131026);
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'Meta לא העבירה את ההודעה למספר הזה (קוד 131026).' });
    });

    it('records a block and says so when the number blocked marketing messages', async () => {
      const res = await refused(400, 131050);
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'המספר הזה חסם הודעות שיווקיות בוואטסאפ.' });
      const rows = await sql`SELECT phone FROM wa_opt_outs`;
      expect(rows.map((r) => r.phone)).toEqual([PHONE]);
    });

    it('asks to retry later when Meta is unavailable', async () => {
      const res = await refused(500, 131016);
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'Meta לא זמינה כרגע. אפשר לנסות שוב בעוד כמה דקות.' });
    });

    it('says it is unclear when no Meta code came back, and never leaks the error', async () => {
      await seedSubscriber();
      vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('socket hang up secret'); }));
      const res = await call(await seedMessage(), { phone: PHONE });
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body).toEqual({ error: 'לא ברור אם ההודעה נשלחה. כדאי לבדוק בטלפון לפני ששולחים שוב.' });
      expect(JSON.stringify(body)).not.toContain('secret');
    });

    it('logs the masked number and never the full one', async () => {
      const warn = vi.spyOn(console, 'warn');
      const error = vi.spyOn(console, 'error');
      await refused(400, 131026);
      const text = [...warn.mock.calls, ...error.mock.calls].flat().join(' ');
      expect(text).toContain('+97250***567');
      expect(text).not.toContain(PHONE);
    });
  });
});
