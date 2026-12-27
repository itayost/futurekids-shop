import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({
  calls: 0,
  statements: [] as { text: string; values: unknown[] }[],
  due: [] as Record<string, unknown>[],
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    db.calls += 1;
    const text = strings.join('?');
    db.statements.push({ text, values });
    if (text.includes('SET claimed_at = ?')) return db.due.splice(0);
    if (text.includes('SELECT EXISTS')) return [{ paid: false }];
    if (text.includes('INSERT INTO wa_cart_sequence_messages')) return [{ attempts: 1 }];
    return [];
  },
}));

const work = vi.hoisted(() => ({ waiting: true, asked: [] as string[], changed: [] as string[] }));
vi.mock('@/lib/cron-work', () => ({
  hasWork: async (job: string) => {
    work.asked.push(job);
    return work.waiting;
  },
  workChanged: (job: string) => work.changed.push(job),
}));

import { GET } from './route';

const SECRET = 'test-cron-secret';
const WHATSAPP_KEYS = [
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_HUB_URL',
  'WHATSAPP_HUB_API_KEY',
  'WHATSAPP_APP_SECRET',
  'WHATSAPP_VERIFY_TOKEN',
];

function request(authorization?: string) {
  const headers: Record<string, string> = authorization ? { authorization } : {};
  return new Request('http://localhost/api/cron/wa-cart-sequences', { headers }) as NextRequest;
}

describe('GET /api/cron/wa-cart-sequences', () => {
  beforeEach(() => {
    Object.assign(work, { waiting: true, asked: [], changed: [] });
    db.calls = 0;
    db.statements = [];
    db.due = [];
    vi.stubEnv('CRON_SECRET', SECRET);
    for (const key of WHATSAPP_KEYS) vi.stubEnv(key, '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('answers 401 without the secret', async () => {
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(db.calls).toBe(0);
  });

  it('answers 401 with a wrong secret', async () => {
    const response = await GET(request('Bearer nope'));
    expect(response.status).toBe(401);
  });

  it('skips and touches nothing when WhatsApp is not configured', async () => {
    const response = await GET(request(`Bearer ${SECRET}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ skipped: 'not-configured' });
    expect(db.calls).toBe(0);
  });

  it('runs a due step as a dry run and never calls Meta when WHATSAPP_DRY_RUN is unset', async () => {
    // A Tuesday noon in Israel, outside quiet hours.
    const noon = new Date('2026-12-08T12:00:00+02:00');
    vi.useFakeTimers({ toFake: ['Date'], now: noon });
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', 'test-phone-id');
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    vi.stubEnv('WHATSAPP_APP_SECRET', 'test-app-secret');
    vi.stubEnv('WHATSAPP_VERIFY_TOKEN', 'test-verify-token');
    vi.stubEnv('WHATSAPP_CART_TEMPLATE_STEP1', 'step1');
    vi.stubEnv('WHATSAPP_DRY_RUN', undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    db.due = [
      {
        id: '1',
        order_id: 'order-1',
        phone: '+972501234567',
        email: 'dana@example.test',
        first_name: 'דנה',
        restore_token: 'tok123',
        created_at: new Date(noon.getTime() - 20 * 60_000).toISOString(),
        next_step: 1,
      },
    ];

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ quiet: false, claimed: 1, dryRun: 1, sent: 0, failed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    const marked = db.statements.find((s) => s.text.includes('UPDATE wa_cart_sequence_messages'));
    expect(marked?.values).toContain('dry_run');
  });

  it('answers 503 and picks up no reminder when the hub cannot give the token', async () => {
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', 'test-phone-id');
    vi.stubEnv('WHATSAPP_HUB_URL', 'https://hub-down.example.test');
    vi.stubEnv('WHATSAPP_HUB_API_KEY', 'hub-key');
    vi.stubEnv('WHATSAPP_APP_SECRET', 'test-app-secret');
    vi.stubEnv('WHATSAPP_VERIFY_TOKEN', 'test-verify-token');
    vi.stubEnv('WHATSAPP_CART_TEMPLATE_STEP1', 'step1');
    vi.stubEnv('WHATSAPP_DRY_RUN', 'false');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00+02:00') });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"error":"internal error"}', { status: 500 })));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.due = [{ id: '1', next_step: 1 }];

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(503);
    expect(db.calls).toBe(0);
  });

  it('stops before the database when nothing waits', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00+02:00') });
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', 'test-phone-id');
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    vi.stubEnv('WHATSAPP_APP_SECRET', 'test-app-secret');
    vi.stubEnv('WHATSAPP_VERIFY_TOKEN', 'test-verify-token');
    vi.stubEnv('WHATSAPP_CART_TEMPLATE_STEP1', 'step1');
    work.waiting = false;

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(await response.json()).toEqual({ idle: true });
    expect(work.asked).toEqual(['cart-sequences']);
    expect(work.changed).toEqual([]);
    expect(db.calls).toBe(0);
  });

  it('does not look for work in quiet hours', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T23:00:00+02:00') });
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', 'test-phone-id');
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    vi.stubEnv('WHATSAPP_APP_SECRET', 'test-app-secret');
    vi.stubEnv('WHATSAPP_VERIFY_TOKEN', 'test-verify-token');
    vi.stubEnv('WHATSAPP_CART_TEMPLATE_STEP1', 'step1');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await GET(request(`Bearer ${SECRET}`));
    expect(work.asked).toEqual([]);
    expect(work.changed).toEqual([]);
  });

  it('looks again after a run that did something', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00+02:00') });
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', 'test-phone-id');
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    vi.stubEnv('WHATSAPP_APP_SECRET', 'test-app-secret');
    vi.stubEnv('WHATSAPP_VERIFY_TOKEN', 'test-verify-token');
    vi.stubEnv('WHATSAPP_CART_TEMPLATE_STEP1', 'step1');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await GET(request(`Bearer ${SECRET}`));
    expect(work.changed).toEqual(['cart-sequences']);
  });
});
