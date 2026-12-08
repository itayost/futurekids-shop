import { beforeEach, describe, expect, it, vi } from 'vitest';

const { calls, record } = vi.hoisted(() => {
  const calls = { list: [] as string[], fail: false };
  const record = (name: string) => async (orderId: string) => {
    calls.list.push(`${name}:${orderId}`);
    if (calls.fail) throw new Error(`${name} down`);
  };
  return { calls, record };
});

vi.mock('@/lib/purchase-event', () => ({ sendOrderPurchaseEvent: record('purchase') }));
vi.mock('@/lib/coupon-usage', () => ({ incrementCouponUsageForOrder: record('coupon') }));
vi.mock('@/lib/member-cart', () => ({ clearMemberCartForOrder: record('member-cart') }));

import { onOrderPaid } from './order-paid';

beforeEach(() => {
  calls.list = [];
  calls.fail = false;
});

describe('onOrderPaid', () => {
  it('sends the purchase event, counts the coupon and clears the member cart', async () => {
    onOrderPaid('order-1', 'verify');
    await Promise.resolve();

    expect(calls.list.sort()).toEqual(['coupon:order-1', 'member-cart:order-1', 'purchase:order-1']);
  });

  it('keeps going when one of them fails', async () => {
    calls.fail = true;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => onOrderPaid('order-1', 'ipn')).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(calls.list).toHaveLength(3);
    expect(errors).toHaveBeenCalledTimes(3);
    errors.mockRestore();
  });
});
