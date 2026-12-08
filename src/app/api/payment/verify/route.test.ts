import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import type { PaymentConfirmation } from '@/lib/payment-confirmation';

const ORDER_ID = '3f1c2a4e-8b7d-4c6a-9e2f-1a2b3c4d5e6f';

const state = vi.hoisted(() => ({
  itemsFail: false,
  allowed: true,
  confirmation: { kind: 'confirmed', receipt: 'invrec:1042' } as PaymentConfirmation | Error,
  confirmCalls: [] as string[],
  paidEvents: [] as string[],
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray) => {
    const text = strings.join('?');
    if (text.includes('FROM order_items')) {
      if (state.itemsFail) throw new Error('db down');
      return [{ product_id: 'ai-book', product_name: 'בינה מלאכותית לילדים', quantity: 2, price: '75.00' }];
    }
    if (text.includes('bundle_discount')) {
      return [{ id: ORDER_ID, bundle_discount: '0.00', coupon_code: null, coupon_discount: '0.00', shipping_cost: '25.00' }];
    }
    throw new Error(`unexpected statement: ${text}`);
  },
}));

vi.mock('@/lib/payment-confirmation', () => ({
  confirmOrderPayment: async (orderId: string) => {
    state.confirmCalls.push(orderId);
    if (state.confirmation instanceof Error) throw state.confirmation;
    return state.confirmation;
  },
}));

vi.mock('@/lib/order-paid', () => ({
  onOrderPaid: (orderId: string) => void state.paidEvents.push(orderId),
}));

vi.mock('@/lib/rate-limit', () => ({
  clientIp: () => '203.0.113.7',
  rateLimitAllows: async () => state.allowed,
}));

import { POST } from './route';

const SUMMARY = {
  id: ORDER_ID,
  items: [{ productId: 'ai-book', name: 'בינה מלאכותית לילדים', price: 75, quantity: 2 }],
  bundleDiscount: 0,
  couponCode: null,
  couponDiscount: 0,
  shipping: 25,
};

async function verify(body: unknown = { orderId: ORDER_ID }) {
  const res = await POST(
    new Request('http://localhost/api/payment/verify', {
      method: 'POST',
      body: JSON.stringify(body),
    }) as NextRequest
  );
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  state.itemsFail = false;
  state.allowed = true;
  state.confirmation = { kind: 'confirmed', receipt: 'invrec:1042' };
  state.confirmCalls = [];
  state.paidEvents = [];
});

describe('POST /api/payment/verify', () => {
  it('returns the order summary once iCount confirms the payment', async () => {
    const { status, body } = await verify();

    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, orderId: ORDER_ID, status: 'PAID', order: SUMMARY });
    expect(state.confirmCalls).toEqual([ORDER_ID]);
    expect(state.paidEvents).toEqual([ORDER_ID]);
  });

  // The hole this route used to have: an order id alone marked it paid.
  it('does not report payment when iCount has no receipt for the order', async () => {
    state.confirmation = { kind: 'unconfirmed' };

    const { status, body } = await verify();

    expect(status).toBe(202);
    expect(body).toEqual({ success: false, pending: true });
    expect(state.paidEvents).toEqual([]);
  });

  it('ignores payment references sent by the browser', async () => {
    state.confirmation = { kind: 'unconfirmed' };

    const { body } = await verify({ orderId: ORDER_ID, paymentId: 'from-browser', docId: 'from-browser' });

    expect(body).toEqual({ success: false, pending: true });
  });

  it('returns the summary when the order was already confirmed', async () => {
    state.confirmation = { kind: 'already_paid' };

    const { status, body } = await verify();

    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, alreadyPaid: true, order: SUMMARY });
    expect(state.paidEvents).toEqual([]);
  });

  it('still confirms the payment when the summary cannot be loaded', async () => {
    state.itemsFail = true;

    const { status, body } = await verify();

    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, order: null });
  });

  it('answers 404 for an unknown order', async () => {
    state.confirmation = { kind: 'not_found' };

    const { status } = await verify();

    expect(status).toBe(404);
  });

  it('refuses an order that is no longer pending', async () => {
    state.confirmation = { kind: 'not_pending', status: 'CANCELLED' };

    const { status, body } = await verify();

    expect(status).toBe(400);
    expect(body.success).not.toBe(true);
  });

  it('asks the page to try again when iCount cannot be reached', async () => {
    state.confirmation = new Error('iCount API error: 502');

    const { status, body } = await verify();

    expect(status).toBe(503);
    expect(body).toMatchObject({ success: false, pending: true });
  });

  it('rejects an order id that is not a uuid without asking iCount', async () => {
    const { status } = await verify({ orderId: "1' OR '1'='1" });

    expect(status).toBe(400);
    expect(state.confirmCalls).toEqual([]);
  });

  it('rejects a missing order id', async () => {
    const { status } = await verify({});

    expect(status).toBe(400);
  });

  it('limits how often one address can ask, without asking iCount', async () => {
    state.allowed = false;

    const { status } = await verify();

    expect(status).toBe(429);
    expect(state.confirmCalls).toEqual([]);
  });
});
