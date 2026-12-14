import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({
  calls: 0,
  statements: [] as string[],
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray) => {
    db.calls += 1;
    const text = strings.join('?');
    db.statements.push(text);
    if (text.includes('count(*) AS n')) return [{ n: 0 }];
    return [];
  },
}));

import { GET } from './route';

const SECRET = 'test-cron-secret';
const KEYS = [
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_HUB_URL',
  'WHATSAPP_HUB_API_KEY',
  'WHATSAPP_APP_SECRET',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_WABA_ID',
];

function request(authorization?: string) {
  const headers: Record<string, string> = authorization ? { authorization } : {};
  return new Request('http://localhost/api/cron/wa-drain-campaigns', { headers }) as NextRequest;
}

function stubWhatsApp() {
  vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', 'test-phone-id');
  vi.stubEnv('WHATSAPP_APP_SECRET', 'test-app-secret');
  vi.stubEnv('WHATSAPP_VERIFY_TOKEN', 'test-verify-token');
  vi.stubEnv('WHATSAPP_WABA_ID', 'test-waba-id');
}

describe('GET /api/cron/wa-drain-campaigns', () => {
  beforeEach(() => {
    db.calls = 0;
    db.statements = [];
    vi.stubEnv('CRON_SECRET', SECRET);
    for (const key of KEYS) vi.stubEnv(key, '');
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
    expect((await GET(request('Bearer nope'))).status).toBe(401);
  });

  it('skips and touches nothing when the WhatsApp business account id is not set', async () => {
    stubWhatsApp();
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    vi.stubEnv('WHATSAPP_WABA_ID', '');

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ skipped: 'not-configured' });
    expect(db.calls).toBe(0);
  });

  it('answers 503 before any claim when the hub gives no token outside dry run', async () => {
    stubWhatsApp();
    vi.stubEnv('WHATSAPP_HUB_URL', 'https://hub-down.example.test');
    vi.stubEnv('WHATSAPP_HUB_API_KEY', 'hub-key');
    vi.stubEnv('WHATSAPP_DRY_RUN', 'false');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"error":"internal error"}', { status: 500 })));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(503);
    expect(db.calls).toBe(0);
  });

  it('in dry run runs the loop and never asks the hub for a token or calls Meta', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00+02:00') });
    stubWhatsApp();
    vi.stubEnv('WHATSAPP_HUB_URL', 'https://hub.example.test');
    vi.stubEnv('WHATSAPP_HUB_API_KEY', 'hub-key');
    vi.stubEnv('WHATSAPP_DRY_RUN', undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ held: null, stopped: null, sent: 0, trial: 0, failed: 0, unknown: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.statements.some((s) => s.includes('campaign_recipients'))).toBe(true);
  });
});
