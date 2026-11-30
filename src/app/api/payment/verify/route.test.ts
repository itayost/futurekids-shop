import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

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
  db.status = 'PENDING';
  db.itemsFail = false;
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
});
