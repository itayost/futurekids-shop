import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const convert = vi.hoisted(() => ({ fn: vi.fn<(id: string) => Promise<number>>(async () => 0) }));
const db = vi.hoisted(() => ({ status: 'PENDING' as 'PENDING' | 'PAID' }));

// after() needs a request scope that Vitest does not have. The mock keeps the
// tasks so a test can run them once the response is out.
const deferred = vi.hoisted(() => ({ tasks: [] as (() => unknown)[] }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: unknown) => {
    deferred.tasks.push(typeof task === 'function' ? (task as () => unknown) : () => task);
  },
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray) => {
    const text = strings.join('?');
    if (text.includes('UPDATE orders')) {
      if (db.status !== 'PENDING') return [];
      db.status = 'PAID';
      return [{ id: 'order-1' }];
    }
    if (text.includes('FROM orders')) return [{ id: 'order-1', status: db.status }];
    return [];
  },
}));

vi.mock('@/lib/purchase-event', () => ({ sendOrderPurchaseEvent: async () => {} }));
vi.mock('@/lib/coupon-usage', () => ({ incrementCouponUsageForOrder: async () => {} }));
vi.mock('@/lib/member-cart', () => ({ clearMemberCartForOrder: async () => {} }));
vi.mock('@/lib/cart-sequence/convert', () => ({ convertCartSequencesForOrder: convert.fn }));

import { POST } from './route';

async function runAfterTasks() {
  for (const task of deferred.tasks.splice(0)) await task();
}

function ipn() {
  return POST(
    new Request('http://localhost/api/payment/ipn', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sale_uniqid: 'sale-1', status: 'success', doc_id: 'doc-1' }),
    }) as NextRequest,
  );
}

beforeEach(() => {
  deferred.tasks = [];
  db.status = 'PENDING';
  convert.fn.mockClear();
  convert.fn.mockResolvedValue(0);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe('POST /api/payment/ipn', () => {
  it('stops the cart reminders after the response when it wins the transition', async () => {
    expect((await ipn()).status).toBe(200);
    expect(convert.fn).not.toHaveBeenCalled();
    await runAfterTasks();
    expect(convert.fn).toHaveBeenCalledWith('order-1');
  });

  it('still answers 200 when stopping the reminders fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    convert.fn.mockRejectedValue(new Error('db down'));
    expect((await ipn()).status).toBe(200);
    await runAfterTasks();
    expect(logged).toHaveBeenCalledWith('WhatsApp reminder stop failed (ipn):', 'db down');
  });

  it('does not touch the reminders when the browser already won the transition', async () => {
    db.status = 'PAID';
    expect((await ipn()).status).toBe(200);
    await runAfterTasks();
    expect(convert.fn).not.toHaveBeenCalled();
  });
});
