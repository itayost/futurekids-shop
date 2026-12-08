import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({ calls: 0 }));

vi.mock('@/lib/db', () => ({
  sql: async () => {
    db.calls += 1;
    return [];
  },
}));

import { GET } from './route';

const SECRET = 'test-cron-secret';
const WHATSAPP_KEYS = [
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_APP_SECRET',
  'WHATSAPP_VERIFY_TOKEN',
];

function request(authorization?: string) {
  const headers: Record<string, string> = authorization ? { authorization } : {};
  return new Request('http://localhost/api/cron/wa-cart-sequences', { headers }) as NextRequest;
}

describe('GET /api/cron/wa-cart-sequences', () => {
  beforeEach(() => {
    db.calls = 0;
    vi.stubEnv('CRON_SECRET', SECRET);
    for (const key of WHATSAPP_KEYS) vi.stubEnv(key, '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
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
});
