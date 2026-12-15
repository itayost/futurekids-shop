import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const ORDER_ID = '3f1c2a4e-8b7d-4c6a-9e2f-1a2b3c4d5e6f';

const state = vi.hoisted(() => ({
  allowed: true,
  claim: true as boolean | Error,
  claims: [] as string[],
}));

vi.mock('@/lib/purchase-report', () => ({
  claimPurchaseReport: async (orderId: string) => {
    state.claims.push(orderId);
    if (state.claim instanceof Error) throw state.claim;
    return state.claim;
  },
}));

vi.mock('@/lib/rate-limit', () => ({
  clientIp: () => '203.0.113.7',
  rateLimitAllows: async () => state.allowed,
}));

import { POST } from './route';

const post = (body: unknown) =>
  POST(
    new Request('https://www.kidcode.org.il/api/payment/purchase-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }) as unknown as NextRequest
  );

beforeEach(() => {
  state.allowed = true;
  state.claim = true;
  state.claims = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/payment/purchase-report', () => {
  it('tells the first browser to report the purchase', async () => {
    const response = await post({ orderId: ORDER_ID });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ report: true });
    expect(state.claims).toEqual([ORDER_ID]);
  });

  it('tells a later browser not to report it', async () => {
    state.claim = false;
    const response = await post({ orderId: ORDER_ID });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ report: false });
  });

  it.each([
    ['a missing order id', {}],
    ['an order id that is not a UUID', { orderId: 'abc' }],
    ['a body that is not JSON', '{oops'],
  ])('refuses %s without touching the database', async (_label, body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(state.claims).toEqual([]);
  });

  it('refuses a caller over the rate limit', async () => {
    state.allowed = false;
    const response = await post({ orderId: ORDER_ID });
    expect(response.status).toBe(429);
    expect(state.claims).toEqual([]);
  });

  it('answers 503 when the database fails, and the page then reports anyway', async () => {
    state.claim = new Error('db down');
    const response = await post({ orderId: ORDER_ID });
    expect(response.status).toBe(503);
  });
});
