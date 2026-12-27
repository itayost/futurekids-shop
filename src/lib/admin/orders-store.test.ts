import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from '@/test/pg';

const state = vi.hoisted(() => ({ db: null as TestDb | null }));
vi.mock('@/lib/db', () => ({
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => state.db!.sql(strings, ...values),
}));

import { countOlderOrders, olderOrders, recentOrders } from './orders-store';

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000);
const add = (id: string, status: string, created: number, shipped: number | null = null) =>
  state.db!.sql`INSERT INTO orders (id, email, status, created_at, shipped_at)
    VALUES (${id}, 'a@b.test', ${status}, ${daysAgo(created)}, ${shipped === null ? null : daysAgo(shipped)})`;
const ids = (orders: { id: string }[]) => orders.map((order) => order.id);

beforeAll(async () => {
  state.db = await createTestDb();
});
beforeEach(() => state.db!.clear());

describe('recent and older orders', () => {
  it('splits every order into exactly one of the two, newest first', async () => {
    await add('new-paid', 'PAID', 1);
    await add('new-sent', 'SHIPPED', 10, 8);
    await add('old-paid', 'PAID', 90);
    await add('old-unpaid', 'PENDING', 80);
    await add('old-sent-now', 'SHIPPED', 70, 1);
    await add('old-sent', 'SHIPPED', 60, 55);
    await add('old-sent-undated', 'SHIPPED', 200);
    await add('old-delivered', 'DELIVERED', 100, 95);
    await add('old-cancelled', 'CANCELLED', 50);

    expect(ids(await recentOrders())).toEqual(['new-paid', 'new-sent', 'old-sent-now', 'old-unpaid', 'old-paid']);
    expect(ids(await olderOrders())).toEqual(['old-cancelled', 'old-sent', 'old-delivered', 'old-sent-undated']);
    expect(await countOlderOrders()).toMatchObject({ all: 4, sent: 3 });
  });

  it('brings the items of an order, and an empty list when it has none', async () => {
    await add('with', 'PAID', 1);
    await add('without', 'PAID', 2);
    await state.db!.sql`INSERT INTO order_items (id, order_id, product_id, product_name, quantity, price)
      VALUES ('i1', 'with', 'ai-book', 'ספר', 2, 75)`;
    const [first, second] = await recentOrders();
    expect(first.items).toEqual([{ id: 'i1', productId: 'ai-book', productName: 'ספר', quantity: 2, price: 75 }]);
    expect(second.items).toEqual([]);
  });

  it('answers zeros for a new shop', async () => {
    expect(await recentOrders()).toEqual([]);
    expect(await countOlderOrders()).toMatchObject({ all: 0, sent: 0 });
  });

  it('gives the older orders another version when one of them changes, and only then', async () => {
    await add('old-a', 'SHIPPED', 60, 55);
    await add('old-b', 'SHIPPED', 70, 65);
    const versions = [(await countOlderOrders()).version];
    const next = async () => versions.push((await countOlderOrders()).version);

    await add('new', 'PAID', 1);
    await next();
    expect(versions[1]).toBe(versions[0]);

    await state.db!.sql`UPDATE orders SET status = 'DELIVERED' WHERE id = 'old-a'`;
    await next();
    await state.db!.sql`DELETE FROM orders WHERE id = 'old-b'`;
    await next();
    expect(new Set(versions).size).toBe(3);
  });
});
