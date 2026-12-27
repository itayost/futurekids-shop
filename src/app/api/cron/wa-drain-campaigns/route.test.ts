import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({
  calls: 0,
  statements: [] as string[],
  used: 0,
  waiting: 0,
  throwOnUsed: false,
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray) => {
    db.calls += 1;
    const text = strings.join('?');
    db.statements.push(text);
    if (text.includes('count(*) AS n')) {
      if (db.throwOnUsed) throw new Error('db down');
      return [{ n: db.used }];
    }
    // claimNext: hands out one queued person per call while any are waiting.
    if (text.includes('UPDATE campaign_recipients r') && text.includes('RETURNING r.campaign_id') && db.waiting > 0) {
      db.waiting -= 1;
      return [
        {
          campaign_id: 1,
          phone: `+9725012${String(10000 + db.waiting)}`,
          first_name: 'דנה',
          attempts: 1,
          name: 'wa_sale',
          uses_name: true,
          image_url: null,
        },
      ];
    }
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
const KEYS = [
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_HUB_URL',
  'WHATSAPP_HUB_API_KEY',
  'WHATSAPP_APP_SECRET',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_WABA_ID',
  'WHATSAPP_DRY_RUN',
  'CAMPAIGN_SEND_RATE_PER_MINUTE',
  'CAMPAIGN_DAILY_CAP',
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
    Object.assign(work, { waiting: true, asked: [], changed: [] });
    db.calls = 0;
    db.statements = [];
    db.used = 0;
    db.waiting = 0;
    db.throwOnUsed = false;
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

  const ran = (pattern: RegExp) => db.statements.filter((s) => pattern.test(s)).length;
  const noon = () => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00+02:00') });
  const graphOk = () =>
    vi.fn().mockImplementation(async () => new Response(JSON.stringify({ messages: [{ id: 'wamid.OK' }] }), { status: 200 }));

  it.each([[undefined], [''], ['true'], ['no']])(
    'WHATSAPP_DRY_RUN=%s: Meta is never called and the person is marked as a trial',
    async (setting) => {
      noon();
      stubWhatsApp();
      vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
      vi.stubEnv('WHATSAPP_DRY_RUN', setting);
      db.waiting = 1;
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      vi.spyOn(console, 'info').mockImplementation(() => {});

      const response = await GET(request(`Bearer ${SECRET}`));

      expect(await response.json()).toMatchObject({ trial: 1, sent: 0 });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(ran(/SET status = 'dry_run'/)).toBe(1);
      expect(ran(/SET status = 'sent'/)).toBe(0);
    },
  );

  it("WHATSAPP_DRY_RUN='false' sends once through Graph for the right number id and marks the person sent", async () => {
    noon();
    stubWhatsApp();
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    vi.stubEnv('WHATSAPP_DRY_RUN', 'false');
    db.waiting = 1;
    const fetchMock = graphOk();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'info').mockImplementation(() => {});

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(await response.json()).toMatchObject({ sent: 1, trial: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/test-phone-id/messages');
    expect(ran(/SET status = 'sent'/)).toBe(1);
    expect(ran(/SET status = 'dry_run'/)).toBe(0);
  });

  it('the rate and the cap reach the loop the right way round', async () => {
    noon();
    stubWhatsApp();
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    vi.stubEnv('WHATSAPP_DRY_RUN', 'false');
    // rate 3, cap 10, 8 used: 2 sends. Swapped it would be rate 10, cap 3: held at the cap.
    vi.stubEnv('CAMPAIGN_SEND_RATE_PER_MINUTE', '3');
    vi.stubEnv('CAMPAIGN_DAILY_CAP', '10');
    db.used = 8;
    db.waiting = 10;
    const fetchMock = graphOk();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'info').mockImplementation(() => {});

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(await response.json()).toMatchObject({ sent: 2, held: null });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('answers 500 when the run throws', async () => {
    noon();
    stubWhatsApp();
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    db.throwOnUsed = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Run failed' });
  });

  it('answers 401 when CRON_SECRET is not set, even with a matching header', async () => {
    vi.stubEnv('CRON_SECRET', undefined);
    expect((await GET(request('Bearer undefined'))).status).toBe(401);
    expect((await GET(request('Bearer '))).status).toBe(401);
    expect(db.calls).toBe(0);
  });

  it('stops before the database when nothing waits', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00+02:00') });
    stubWhatsApp();
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    work.waiting = false;

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(await response.json()).toEqual({ idle: true });
    expect(work.asked).toEqual(['whatsapp-campaigns']);
    expect(work.changed).toEqual([]);
    expect(db.calls).toBe(0);
  });

  it('does not look for work in quiet hours', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T23:00:00+02:00') });
    stubWhatsApp();
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    await GET(request(`Bearer ${SECRET}`));
    expect(work.asked).toEqual([]);
    expect(work.changed).toEqual([]);
  });

  it('looks again after a run that did something', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00+02:00') });
    stubWhatsApp();
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
    await GET(request(`Bearer ${SECRET}`));
    expect(work.changed).toEqual(['whatsapp-campaigns']);
  });
});
