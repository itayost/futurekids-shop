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

const changed = vi.hoisted(() => ({ jobs: [] as string[] }));
vi.mock('@/lib/cron-work', () => ({ workChanged: (job: string) => changed.jobs.push(job) }));

import { PATCH } from './route';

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

function patch(id: string, body: unknown) {
  const request = new Request(`http://localhost/api/admin/whatsapp/campaigns/${id}`, {
    method: 'PATCH',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
  return PATCH(request, { params: Promise.resolve({ id }) });
}

describe('admin WhatsApp campaign PATCH route', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    state.db = await createTestDb();
  });
  beforeEach(async () => {
    changed.jobs = [];
    state.admin = true;
    vi.unstubAllEnvs();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setEnv(ENV);
    await state.db!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v);

  async function seedCampaign(status: string) {
    const t = await sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES ('wa_1', 't', 'b', false, 'approved') RETURNING id`;
    const c = await sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (${t[0].id}, ${status}, true) RETURNING id`;
    return String(c[0].id);
  }

  it('is 401 without admin', async () => {
    state.admin = false;
    expect((await patch('1', { action: 'pause' })).status).toBe(401);
  });

  it('checks the admin before the configuration, the id and the body', async () => {
    state.admin = false;
    setEnv({});
    expect((await patch('abc', 'not json')).status).toBe(401);
  });

  it('is 503 without configuration', async () => {
    setEnv({});
    const res = await patch('1', { action: 'pause' });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'הוואטסאפ עוד לא מוגדר באתר.' });
  });

  it('is 400 for a bad id, an unknown action or an unreadable body', async () => {
    for (const id of ['0', '-1', '1.5', 'abc', '99999999999999999999']) {
      expect((await patch(id, { action: 'pause' })).status).toBe(400);
    }
    for (const body of [{ action: 'delete' }, {}, { action: 7 }, 'not json', 'null']) {
      const res = await patch('1', body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'הבקשה לא תקינה. רעננו את הדף ונסו שוב.' });
    }
  });

  it('pauses a sending campaign with the manual note', async () => {
    const id = await seedCampaign('sending');
    const res = await patch(id, { action: 'pause' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const rows = await sql`SELECT status, note FROM campaigns WHERE id = ${id}`;
    expect(rows[0]).toMatchObject({ status: 'paused', note: 'נעצר ידנית.' });
  });

  it('resumes a paused campaign and clears the note', async () => {
    const id = await seedCampaign('paused');
    await sql`UPDATE campaigns SET note = 'x' WHERE id = ${id}`;
    const res = await patch(id, { action: 'resume' });
    expect(res.status).toBe(200);
    expect(changed.jobs).toContain('whatsapp-campaigns');
    const rows = await sql`SELECT status, note FROM campaigns WHERE id = ${id}`;
    expect(rows[0]).toMatchObject({ status: 'sending', note: '' });
  });

  it('ends a stopped campaign early, and the people who waited are let go', async () => {
    const id = await seedCampaign('paused');
    await sql`INSERT INTO campaign_recipients (campaign_id, phone) VALUES (${id}, '+972501111111')`;
    expect((await patch(id, { action: 'finish' })).status).toBe(200);
    expect(await sql`SELECT status FROM campaigns`).toEqual([{ status: 'done' }]);
    expect(await sql`SELECT status FROM campaign_recipients`).toEqual([{ status: 'cancelled' }]);
  });

  it('does not end a campaign that is running', async () => {
    const id = await seedCampaign('sending');
    expect((await patch(id, { action: 'finish' })).status).toBe(409);
  });

  it('is 409 when the campaign is already done, for both actions', async () => {
    const id = await seedCampaign('done');
    for (const action of ['pause', 'resume']) {
      const res = await patch(id, { action });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'מצב השליחה השתנה בינתיים.' });
    }
    expect((await sql`SELECT status FROM campaigns WHERE id = ${id}`)[0].status).toBe('done');
  });

  it('is 409 when pausing one already paused, or resuming one already sending', async () => {
    const paused = await seedCampaign('paused');
    expect((await patch(paused, { action: 'pause' })).status).toBe(409);
    await state.db!.clear();
    const sending = await seedCampaign('sending');
    expect((await patch(sending, { action: 'resume' })).status).toBe(409);
  });

  it('answers 500 with a Hebrew error when the database fails', async () => {
    const real = state.db!;
    state.db = { ...real, sql: () => Promise.reject(new Error('db down')) } as unknown as typeof real;
    try {
      const res = await patch('1', { action: 'pause' });
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'השינוי לא נשמר. אפשר לנסות שוב.' });
    } finally {
      state.db = real;
    }
  });
});
