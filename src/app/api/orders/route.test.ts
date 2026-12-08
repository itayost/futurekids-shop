import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({ found: true }));
const seq = vi.hoisted(() => ({
  convert: vi.fn<(id: string) => Promise<number>>(async () => 1),
  stop: vi.fn<(id: string) => Promise<number>>(async () => 1),
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    if (text.includes('UPDATE orders')) return db.found ? [{ id: values[1], status: values[0] }] : [];
    return [];
  },
}));
vi.mock('@/lib/admin-auth', () => ({ isAdmin: async () => true }));
vi.mock('@/lib/cart-sequence/convert', () => ({
  convertCartSequencesForOrder: seq.convert,
  stopCartSequencesForOrder: seq.stop,
}));

import { PATCH } from './route';

async function patch(status: string) {
  const res = await PATCH(
    new Request('http://localhost/api/orders', {
      method: 'PATCH',
      body: JSON.stringify({ orderId: 'order-1', status }),
    }) as NextRequest
  );
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  db.found = true;
  seq.convert.mockClear();
  seq.stop.mockClear();
  seq.convert.mockResolvedValue(1);
  seq.stop.mockResolvedValue(1);
});

describe('PATCH /api/orders', () => {
  it.each(['PAID', 'SHIPPED', 'DELIVERED'])('converts the reminders when the status becomes %s', async (status) => {
    const { body } = await patch(status);
    expect(body.success).toBe(true);
    expect(seq.convert).toHaveBeenCalledWith('order-1');
    expect(seq.stop).not.toHaveBeenCalled();
  });

  it('stops the reminders when the order is cancelled', async () => {
    await patch('CANCELLED');
    expect(seq.stop).toHaveBeenCalledWith('order-1');
    expect(seq.convert).not.toHaveBeenCalled();
  });

  it('leaves the reminders alone when the status goes back to pending', async () => {
    await patch('PENDING');
    expect(seq.convert).not.toHaveBeenCalled();
    expect(seq.stop).not.toHaveBeenCalled();
  });

  it('still answers success when the reminder update fails', async () => {
    seq.convert.mockRejectedValue(new Error('db down'));
    const { status, body } = await patch('PAID');
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('answers 404 and touches no reminders when the order does not exist', async () => {
    db.found = false;
    const { status } = await patch('PAID');
    expect(status).toBe(404);
    expect(seq.convert).not.toHaveBeenCalled();
    expect(seq.stop).not.toHaveBeenCalled();
  });
});
