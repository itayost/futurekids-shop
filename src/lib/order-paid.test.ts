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
const convert = vi.hoisted(() => ({ fn: vi.fn<(id: string) => Promise<number>>(async () => 0) }));
vi.mock('@/lib/cart-sequence/convert', () => ({ convertCartSequencesForOrder: convert.fn }));

// after() needs a request scope that Vitest does not have. The mock keeps the
// tasks so a test can run them once the response is out.
const deferred = vi.hoisted(() => ({ tasks: [] as (() => unknown)[] }));
vi.mock('next/server', () => ({
  after: (task: unknown) => {
    deferred.tasks.push(typeof task === 'function' ? (task as () => unknown) : () => task);
  },
}));

async function runAfterTasks() {
  for (const task of deferred.tasks.splice(0)) await task();
}

import { onOrderPaid } from './order-paid';

beforeEach(() => {
  calls.list = [];
  calls.fail = false;
  deferred.tasks = [];
  convert.fn.mockReset();
  convert.fn.mockResolvedValue(0);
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

  it('stops the order\'s WhatsApp reminders once the response is out', async () => {
    onOrderPaid('order-1', 'verify');
    expect(convert.fn).not.toHaveBeenCalled();

    await runAfterTasks();

    expect(convert.fn).toHaveBeenCalledWith('order-1');
  });

  it('logs and carries on when stopping the reminders fails', async () => {
    convert.fn.mockRejectedValue(new Error('db down'));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    onOrderPaid('order-1', 'ipn');
    await expect(runAfterTasks()).resolves.toBeUndefined();

    expect(errors).toHaveBeenCalledWith('WhatsApp reminder stop failed (ipn):', 'db down');
    errors.mockRestore();
  });
});
