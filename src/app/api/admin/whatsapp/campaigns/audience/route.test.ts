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

import { GET } from './route';

const ENV = {
  WHATSAPP_PHONE_NUMBER_ID: '555',
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify',
  WHATSAPP_ACCESS_TOKEN: 'static-token-secret',
  WHATSAPP_WABA_ID: 'waba-1',
};

function setEnv(env: Record<string, string>) {
  for (const key of Object.keys(process.env).filter((k) => k.startsWith('WHATSAPP_'))) vi.stubEnv(key, '');
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

function request(query: string) {
  return new Request(`http://localhost/api/admin/whatsapp/campaigns/audience${query}`);
}

// Fragments are composed into bigger statements and never awaited, so only awaiting fails.
const failingSql = () => ({ then: (_ok: unknown, fail: (e: Error) => void) => fail(new Error('db down')) });

describe('admin WhatsApp campaign audience route', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    state.db = await createTestDb();
  });
  beforeEach(async () => {
    state.admin = true;
    vi.unstubAllEnvs();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setEnv(ENV);
    await state.db!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v);

  it('is 401 without admin', async () => {
    state.admin = false;
    expect((await GET(request('?messageId=1'))).status).toBe(401);
  });

  it('checks the admin before the configuration and the query', async () => {
    state.admin = false;
    setEnv({});
    expect((await GET(request('?messageId=abc'))).status).toBe(401);
  });

  it('is 503 without configuration', async () => {
    setEnv({});
    const res = await GET(request('?messageId=1'));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'הוואטסאפ עוד לא מוגדר באתר.' });
  });

  it('is 400 unless messageId is a positive safe integer', async () => {
    for (const query of ['', '?messageId=', '?messageId=0', '?messageId=-1', '?messageId=1.5', '?messageId=abc', '?messageId=1e3', '?messageId=99999999999999999999', '?messageId=2147483648']) {
      const res = await GET(request(query));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'הבקשה לא תקינה. רעננו את הדף ונסו שוב.' });
    }
  });

  it('counts the people the message would reach, without anyone who opted out', async () => {
    const rows = await sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES ('wa_1', 't', 'b', false, 'approved') RETURNING id`;
    for (const phone of ['+972500000001', '+972500000002', '+972500000003']) {
      await sql`INSERT INTO wa_subscribers (phone, first_name, email, consent_text) VALUES (${phone}, 'a', ${`${phone}@example.test`}, 'c')`;
    }
    await sql`INSERT INTO wa_opt_outs (phone, reason) VALUES ('+972500000003', 'stop')`;
    const res = await GET(request(`?messageId=${rows[0].id}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 2 });
  });

  it('answers 500 with a Hebrew error when the database fails', async () => {
    const real = state.db!;
    state.db = { ...real, sql: failingSql } as unknown as typeof real;
    try {
      const res = await GET(request('?messageId=1'));
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'שגיאה בספירת הרשימה' });
    } finally {
      state.db = real;
    }
  });
});
