import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const drain = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock('@/lib/email-campaigns/drain', () => ({ drainEmailCampaigns: drain.run }));
vi.mock('@/lib/email-campaigns/campaigns', () => ({ marker: 'store' }));
vi.mock('@/lib/email-campaigns/resend-batch', () => ({ sendBatch: vi.fn(async () => ({ kind: 'ok' })) }));
// The shop's readiness (address and secrets) is shop.ts's own test; here only what the route does with it.
const shop = vi.hoisted(() => ({ ready: vi.fn((options: { real: boolean }) => options.real) }));
vi.mock('@/lib/email-campaigns/shop', () => ({ isSenderReady: shop.ready }));

const work = vi.hoisted(() => ({ waiting: true, asked: [] as string[], changed: [] as string[] }));
vi.mock('@/lib/cron-work', () => ({
  hasWork: async (job: string) => {
    work.asked.push(job);
    return work.waiting;
  },
  workChanged: (job: string) => work.changed.push(job),
}));

import { GET } from './route';
import * as resend from '@/lib/email-campaigns/resend-batch';

const SECRET = 'test-cron-secret';
const SUMMARY = { held: null, stopped: null, sent: 2, trial: 0, failed: 0, unknown: 0 };

function request(authorization?: string) {
  const headers: Record<string, string> = authorization ? { authorization } : {};
  return new Request('http://localhost/api/cron/email-drain-campaigns', { headers }) as NextRequest;
}

describe('GET /api/cron/email-drain-campaigns', () => {
  beforeEach(() => {
    Object.assign(work, { waiting: true, asked: [], changed: [] });
    drain.run.mockReset();
    drain.run.mockResolvedValue(SUMMARY);
    shop.ready.mockClear();
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('EMAIL_CAMPAIGN_DRY_RUN', undefined);
    vi.stubEnv('EMAIL_CAMPAIGN_BATCH_SIZE', undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('answers 401 without the secret and does not run the loop', async () => {
    expect((await GET(request())).status).toBe(401);
    expect(drain.run).not.toHaveBeenCalled();
  });

  it('answers 401 with a wrong secret', async () => {
    expect((await GET(request('Bearer nope'))).status).toBe(401);
    expect(drain.run).not.toHaveBeenCalled();
  });

  it('answers 401 when CRON_SECRET is not set, even with a matching header', async () => {
    vi.stubEnv('CRON_SECRET', undefined);
    expect((await GET(request('Bearer undefined'))).status).toBe(401);
    expect((await GET(request('Bearer '))).status).toBe(401);
    expect(drain.run).not.toHaveBeenCalled();
  });

  it('runs the loop with the config and answers its summary', async () => {
    vi.stubEnv('EMAIL_CAMPAIGN_DRY_RUN', 'false');
    vi.stubEnv('EMAIL_CAMPAIGN_BATCH_SIZE', '40');

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SUMMARY);
    expect(drain.run).toHaveBeenCalledTimes(1);
    const deps = drain.run.mock.calls[0][0];
    expect(deps).toMatchObject({ dryRun: false, batchSize: 40, senderReady: true });
    expect(deps.store).toMatchObject({ marker: 'store' });
  });

  it('tells the loop whether a real send can go', async () => {
    await GET(request(`Bearer ${SECRET}`));
    expect(shop.ready).toHaveBeenCalledWith({ real: true });
    expect(drain.run.mock.calls[0][0].senderReady).toBe(true);

    shop.ready.mockReturnValueOnce(false);
    await GET(request(`Bearer ${SECRET}`));
    expect(drain.run.mock.calls[1][0].senderReady).toBe(false);
  });

  it('keeps dry run on by default', async () => {
    await GET(request(`Bearer ${SECRET}`));
    expect(drain.run.mock.calls[0][0]).toMatchObject({ dryRun: true, batchSize: 100 });
  });

  it('sends through Resend with the loop key as the idempotency key', async () => {
    await GET(request(`Bearer ${SECRET}`));
    const deps = drain.run.mock.calls[0][0];
    await deps.send([], 'key-1');
    expect(resend.sendBatch).toHaveBeenCalledWith([], { idempotencyKey: 'key-1' });
  });

  it('answers 500 with a generic body and no address in the log when the run throws', async () => {
    drain.run.mockRejectedValue(new Error('boom for dana@example.com'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Run failed' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(spy.mock.calls[0].join(' '))).not.toContain('dana@example.com');
  });

  it('stops before the loop when nothing waits', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00+02:00') });
    work.waiting = false;

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(await response.json()).toEqual({ idle: true });
    expect(work.asked).toEqual(['email-campaigns']);
    expect(work.changed).toEqual([]);
    expect(drain.run).not.toHaveBeenCalled();
  });

  it('does not look for work in quiet hours', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T23:00:00+02:00') });
    await GET(request(`Bearer ${SECRET}`));
    expect(work.asked).toEqual([]);
    expect(work.changed).toEqual([]);
  });

  it('looks again after a run that did something', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00+02:00') });
    await GET(request(`Bearer ${SECRET}`));
    expect(work.changed).toEqual(['email-campaigns']);
  });
});
