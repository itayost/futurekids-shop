import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({
  admin: true,
  db: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
  fail: false,
}));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) =>
    state.fail ? Promise.reject(new Error('value +972501234567 is bad')) : state.db!.sql(s, ...v),
}));

import { POPUP_PHONE_ERROR } from '@/lib/whatsapp/consent-text';
import { claimNext, skipOptedOut } from '@/lib/wa-marketing/campaigns';
import { saveSubscriber } from '@/lib/wa-marketing/subscribers';
import { POST } from './route';

const PHONE = '+972501234567';

const call = (body: unknown) =>
  POST(
    new Request('http://localhost/api/admin/whatsapp/opt-outs', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
  );

describe('POST /api/admin/whatsapp/opt-outs', () => {
  const fetchMock = vi.fn();
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    state.db = await createTestDb();
  });
  beforeEach(async () => {
    state.admin = true;
    state.fail = false;
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await state.db!.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v);
  const optOuts = () => sql`SELECT phone, reason, raw_message FROM wa_opt_outs`;

  it('is 401 without admin, before the body is looked at, and removes nobody', async () => {
    state.admin = false;
    expect((await call({ phone: PHONE })).status).toBe(401);
    expect((await call('not json')).status).toBe(401);
    expect(await optOuts()).toEqual([]);
  });

  it('is 400 for anything that is not an Israeli mobile', async () => {
    for (const body of [{ phone: '12345' }, { phone: '03-1234567' }, { phone: '' }, { phone: 5 }, {}, 'null', 'not json']) {
      const res = await call(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: POPUP_PHONE_ERROR });
    }
    expect(await optOuts()).toEqual([]);
  });

  it.each(['true', 'false'])('removes the number everywhere and sends nothing, with dry run %s', async (dryRun) => {
    vi.stubEnv('WHATSAPP_DRY_RUN', dryRun);
    await saveSubscriber({ phone: PHONE, firstName: 'דנה', email: 'dana@example.test' });
    const res = await call({ phone: '050-123 4567' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ removed: true });
    expect(await optOuts()).toEqual([{ phone: PHONE, reason: 'admin', raw_message: '' }]);
    expect(await sql`SELECT email FROM club_members WHERE unsubscribed_at IS NOT NULL`).toEqual([
      { email: 'dana@example.test' },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('removes a number that is on no list, and answers the same the second time', async () => {
    for (let i = 0; i < 2; i++) {
      const res = await call({ phone: PHONE });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ removed: true });
    }
    expect(await optOuts()).toHaveLength(1);
  });

  it('a removed person who waits in a campaign is never sent to', async () => {
    await saveSubscriber({ phone: PHONE, firstName: 'דנה', email: 'dana@example.test' });
    await sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES ('t', 'T', 'b', false, 'approved')`;
    await sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (1, 'sending', false)`;
    await sql`INSERT INTO campaign_recipients (campaign_id, phone) VALUES (1, ${PHONE})`;
    await call({ phone: PHONE });
    expect(await claimNext(false)).toBeNull();
    expect(await skipOptedOut()).toBe(1);
  });

  it('is 500 with a Hebrew text and a masked log line when the removal fails', async () => {
    state.fail = true;
    const res = await call({ phone: PHONE });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'ההסרה לא הושלמה. נסו שוב.' });
    const logged = vi.mocked(console.error).mock.calls.flat().join(' ');
    expect(logged).toContain('+97250***567');
    expect(logged).not.toContain('501234567');
  });
});
