import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import type { PaymentConfirmation } from '@/lib/payment-confirmation';

const state = vi.hoisted(() => ({
  allowed: true,
  // Pending orders the database holds, by buyer email and by stored sale id.
  pendingByEmail: {} as Record<string, string[]>,
  pendingBySale: {} as Record<string, string[]>,
  statements: [] as string[],
  confirmations: {} as Record<string, PaymentConfirmation>,
  confirmCalls: [] as string[],
  paidEvents: [] as Array<[string, string]>,
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    state.statements.push(text);
    if (text.includes('LOWER(email)')) {
      return (state.pendingByEmail[String(values[0]).toLowerCase()] ?? []).map((id) => ({ id }));
    }
    if (text.includes('icount_doc_id')) {
      return (state.pendingBySale[String(values[0])] ?? []).map((id) => ({ id }));
    }
    throw new Error(`unexpected statement: ${text}`);
  },
}));

vi.mock('@/lib/payment-confirmation', () => ({
  confirmOrderPayment: async (orderId: string) => {
    state.confirmCalls.push(orderId);
    return state.confirmations[orderId] ?? { kind: 'unconfirmed' };
  },
}));

vi.mock('@/lib/order-paid', () => ({
  onOrderPaid: (orderId: string, source: string) => void state.paidEvents.push([orderId, source]),
}));

vi.mock('@/lib/rate-limit', () => ({
  clientIp: () => '198.51.100.4',
  rateLimitAllows: async () => state.allowed,
}));

import { POST } from './route';

// The documented paypage IPN fields (values made up).
const IPN = {
  cp: '6',
  doctype: 'invrec',
  docnum: '1042',
  sum: '149.50',
  customer_email: 'Buyer@Example.com',
  customer_phone: '050-1234567',
  customer_name: 'Dana Buyer',
  confirmation_code: '0123456',
};

async function notify(fields: Record<string, string>, as: 'form' | 'json' = 'form') {
  const init: RequestInit =
    as === 'json'
      ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fields) }
      : {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(fields).toString(),
        };
  const res = await POST(new Request('http://localhost/api/payment/ipn', init) as NextRequest);
  return { status: res.status, body: await res.json() };
}

let logs: unknown[][];

beforeEach(() => {
  state.allowed = true;
  state.pendingByEmail = { 'buyer@example.com': ['order-1'] };
  state.pendingBySale = {};
  state.statements = [];
  state.confirmations = { 'order-1': { kind: 'confirmed', receipt: 'invrec:1042' } };
  state.confirmCalls = [];
  state.paidEvents = [];
  logs = [];
  const keep = (...args: unknown[]) => void logs.push(args);
  vi.spyOn(console, 'log').mockImplementation(keep);
  vi.spyOn(console, 'error').mockImplementation(keep);
  vi.spyOn(console, 'warn').mockImplementation(keep);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/payment/ipn', () => {
  it("confirms the buyer's pending order with iCount and runs the paid follow-ups once", async () => {
    const { status, body } = await notify(IPN);

    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, confirmed: true });
    expect(state.confirmCalls).toEqual(['order-1']);
    expect(state.paidEvents).toEqual([['order-1', 'ipn']]);
  });

  it('accepts the notification as JSON too', async () => {
    const { status } = await notify(IPN, 'json');

    expect(status).toBe(200);
    expect(state.paidEvents).toEqual([['order-1', 'ipn']]);
  });

  // The notification is unsigned, so it can only point at orders to check.
  it('marks nothing paid when iCount has no receipt for the order', async () => {
    state.confirmations = {};

    const { status, body } = await notify(IPN);

    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, confirmed: false });
    expect(state.paidEvents).toEqual([]);
  });

  it('checks each pending order of the buyer until one is confirmed', async () => {
    state.pendingByEmail = { 'buyer@example.com': ['order-2', 'order-1'] };

    await notify(IPN);

    expect(state.confirmCalls).toEqual(['order-2', 'order-1']);
    expect(state.paidEvents).toEqual([['order-1', 'ipn']]);
  });

  it('finds the order by the sale id stored at checkout when there is no email', async () => {
    state.pendingByEmail = {};
    state.pendingBySale = { 'sale-uniqid-1': ['order-1'] };

    await notify({ sale_uniqid: 'sale-uniqid-1', status: 'success' });

    expect(state.paidEvents).toEqual([['order-1', 'ipn']]);
  });

  it('checks the order its sale id names before the buyer\'s other pending orders', async () => {
    state.pendingByEmail = { 'buyer@example.com': ['order-3', 'order-2', 'order-4'] };
    state.pendingBySale = { 'sale-uniqid-1': ['order-1'] };

    await notify({ ...IPN, sale_uniqid: 'sale-uniqid-1' });

    expect(state.confirmCalls[0]).toBe('order-1');
    expect(state.paidEvents).toEqual([['order-1', 'ipn']]);
  });

  it('never marks an order failed or changes it directly', async () => {
    state.confirmations = {};

    await notify({ ...IPN, status: 'failure' });

    expect(state.statements.some((s) => /UPDATE/i.test(s))).toBe(false);
  });

  it('rejects a notification that names neither a buyer nor a sale', async () => {
    const { status } = await notify({ docnum: '1042' });

    expect(status).toBe(400);
    expect(state.confirmCalls).toEqual([]);
  });

  it("keeps the buyer's details out of the logs", async () => {
    await notify(IPN);

    const logged = JSON.stringify(logs);
    expect(logged).not.toContain('Buyer@Example.com');
    expect(logged.toLowerCase()).not.toContain('buyer@example.com');
    expect(logged).not.toContain('050-1234567');
    expect(logged).not.toContain('Dana Buyer');
  });

  it('limits how often one address can notify', async () => {
    state.allowed = false;

    const { status } = await notify(IPN);

    expect(status).toBe(429);
    expect(state.confirmCalls).toEqual([]);
  });
});
