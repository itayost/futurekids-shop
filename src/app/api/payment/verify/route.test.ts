import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const convert = vi.hoisted(() => ({ fn: vi.fn<(id: string) => Promise<number>>(async () => 0) }));

// after() needs a request scope that Vitest does not have. The mock keeps the
// tasks so a test can run them once the response is out.
const deferred = vi.hoisted(() => ({ tasks: [] as (() => unknown)[] }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: unknown) => {
    deferred.tasks.push(typeof task === 'function' ? (task as () => unknown) : () => task);
  },
}));

async function runAfterTasks() {
  for (const task of deferred.tasks.splice(0)) await task();
}

const db = vi.hoisted(() => ({
  status: 'PENDING' as 'PENDING' | 'PAID',
  itemsFail: false,
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray) => {
    const text = strings.join('?');
    if (text.includes('UPDATE orders')) {
      if (db.status !== 'PENDING') return [];
      db.status = 'PAID';
      return [{ id: 'order-1', status: 'PAID' }];
    }
    if (text.includes('FROM order_items')) {
      if (db.itemsFail) throw new Error('db down');
      return [{ product_id: 'ai-book', product_name: 'בינה מלאכותית לילדים', quantity: 2, price: '75.00' }];
    }
    if (text.includes('bundle_discount')) {
      return [{ id: 'order-1', bundle_discount: '0.00', coupon_code: null, coupon_discount: '0.00', shipping_cost: '25.00' }];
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

const ORDER = {
  id: 'order-1',
  items: [{ productId: 'ai-book', name: 'בינה מלאכותית לילדים', price: 75, quantity: 2 }],
  bundleDiscount: 0,
  couponCode: null,
  couponDiscount: 0,
  shipping: 25,
};

async function verify() {
  const res = await POST(
    new Request('http://localhost/api/payment/verify', {
      method: 'POST',
      body: JSON.stringify({ orderId: 'order-1' }),
    }) as NextRequest
  );
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  deferred.tasks = [];
  db.status = 'PENDING';
  db.itemsFail = false;
  convert.fn.mockClear();
  convert.fn.mockResolvedValue(0);
});

describe('POST /api/payment/verify', () => {
  it('returns the order summary for the purchase event once the payment is confirmed', async () => {
    const { status, body } = await verify();
    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, order: ORDER });
  });

  it('returns the summary when the IPN already marked the order paid', async () => {
    db.status = 'PAID';
    const { body } = await verify();
    expect(body).toMatchObject({ success: true, alreadyPaid: true, order: ORDER });
  });

  it('still confirms the payment when the summary cannot be loaded', async () => {
    db.itemsFail = true;
    const { status, body } = await verify();
    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, order: null });
  });

  it('stops the cart reminders after the response when it wins the transition', async () => {
    await verify();
    expect(convert.fn).not.toHaveBeenCalled();
    await runAfterTasks();
    expect(convert.fn).toHaveBeenCalledWith('order-1');
  });

  it('still answers success when stopping the reminders fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    convert.fn.mockRejectedValue(new Error('db down'));
    const { status, body } = await verify();
    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true });
    await runAfterTasks();
    expect(logged).toHaveBeenCalledWith('WhatsApp reminder stop failed (verify):', 'db down');
    logged.mockRestore();
  });

  it('does not touch the reminders when the IPN already won the transition', async () => {
    db.status = 'PAID';
    await verify();
    await runAfterTasks();
    expect(convert.fn).not.toHaveBeenCalled();
  });
});
