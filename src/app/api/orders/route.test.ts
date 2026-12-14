import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

interface Update {
  text: string;
  values: unknown[];
}
const db = vi.hoisted(() => ({ rows: null as { id: string; status: string }[] | null, updates: [] as Update[] }));
const seq = vi.hoisted(() => ({
  convert: vi.fn<(id: string) => Promise<number>>(async () => 1),
  stop: vi.fn<(id: string) => Promise<number>>(async () => 1),
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    if (!text.includes('UPDATE orders')) return [];
    db.updates.push({ text, values });
    const ids = values.find(Array.isArray) as string[];
    return db.rows ?? ids.map((id) => ({ id, status: values[0] as string }));
  },
}));
vi.mock('@/lib/admin-auth', () => ({ isAdmin: async () => true }));
vi.mock('@/lib/cart-sequence/convert', () => ({
  convertCartSequencesForOrder: seq.convert,
  stopCartSequencesForOrder: seq.stop,
}));

import { PATCH } from './route';

async function send(payload: unknown) {
  const res = await PATCH(
    new Request('http://localhost/api/orders', { method: 'PATCH', body: JSON.stringify(payload) }) as NextRequest
  );
  return { status: res.status, body: await res.json() };
}

const patch = (status: string) => send({ orderId: 'order-1', status });

beforeEach(() => {
  db.rows = null;
  db.updates = [];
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
    db.rows = [];
    const { status } = await patch('PAID');
    expect(status).toBe(404);
    expect(seq.convert).not.toHaveBeenCalled();
    expect(seq.stop).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/orders with several orders', () => {
  it('changes them in one statement and answers the ones it changed', async () => {
    const { status, body } = await send({ orderIds: ['a', 'b'], status: 'SHIPPED', from: 'PAID' });
    expect(status).toBe(200);
    expect(body.orders.map((o: { id: string }) => o.id)).toEqual(['a', 'b']);
    expect(db.updates).toHaveLength(1);
    expect(seq.convert.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
  });

  it('only touches orders that are still in the status it was told', async () => {
    await send({ orderIds: ['a'], status: 'SHIPPED', from: 'PAID' });
    expect(db.updates[0].text).toMatch(/status = \?/);
    expect(db.updates[0].values).toContain('PAID');

    // "b" was cancelled in another tab, so the database leaves it out.
    db.rows = [{ id: 'a', status: 'SHIPPED' }];
    seq.convert.mockClear();
    const { body } = await send({ orderIds: ['a', 'b'], status: 'SHIPPED', from: 'PAID' });
    expect(body.orders).toEqual([{ id: 'a', status: 'SHIPPED' }]);
    expect(seq.convert.mock.calls).toEqual([['a']]);
  });

  it('keeps going through the reminders when one of them fails', async () => {
    seq.convert.mockRejectedValueOnce(new Error('db down'));
    const { status } = await send({ orderIds: ['a', 'b'], status: 'SHIPPED' });
    expect(status).toBe(200);
    expect(seq.convert).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an empty list', { orderIds: [], status: 'SHIPPED' }],
    ['something that is not a list of ids', { orderIds: ['a', 7], status: 'SHIPPED' }],
    ['too many orders', { orderIds: Array.from({ length: 501 }, (_, i) => `o${i}`), status: 'SHIPPED' }],
    ['an unknown status', { orderIds: ['a'], status: 'LOST' }],
    ['an unknown starting status', { orderIds: ['a'], status: 'PAID', from: 'LOST' }],
    ['no order at all', { status: 'PAID' }],
    ['a body that is not an object', null],
  ])('refuses %s', async (_name, payload) => {
    const { status } = await send(payload);
    expect(status).toBe(400);
    expect(db.updates).toHaveLength(0);
  });
});
