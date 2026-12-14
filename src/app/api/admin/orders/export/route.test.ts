import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

interface Statement {
  text: string;
  values: unknown[];
}

const state = vi.hoisted(() => ({
  admin: true,
  rows: [] as Record<string, unknown>[],
  statements: [] as Statement[],
  stampFails: false,
  // Orders that another download took first.
  taken: [] as string[],
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    state.statements.push({ text, values });
    if (!text.includes('UPDATE orders')) return state.rows;
    if (state.stampFails) throw new Error('db down');
    const ids = values.find(Array.isArray) as string[];
    return ids.filter((id) => !state.taken.includes(id)).map((id) => ({ id }));
  },
}));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/pickup-points', () => ({ getPickupPoints: async () => [] }));
vi.mock('@/lib/products', () => ({
  getProductById: (id: string) => (id === 'new-book' ? { name: 'ספר חדש', preorder: { shipsBy: 'ינואר 2027' } } : { name: id }),
}));

import { POST } from './route';

const row = (id: string, productId = 'ai-book') => ({
  id,
  first_name: id,
  last_name: '',
  phone: '0500000034',
  address: 'רחוב הדוגמה 1',
  city: 'רמת גן',
  street: null,
  house_number: null,
  apartment: null,
  shipping_method: 'delivery',
  pickup_point_code: null,
  pickup_point_name: null,
  items: [{ productId, productName: productId, quantity: 1, price: 89 }],
});

const post = (payload: unknown) =>
  POST(
    new Request('http://localhost/api/admin/orders/export', { method: 'POST', body: JSON.stringify(payload) }) as NextRequest
  );

const select = () => state.statements.find((s) => s.text.includes('SELECT'));
const stamp = () => state.statements.find((s) => s.text.includes('UPDATE orders'));

beforeEach(() => {
  state.admin = true;
  state.rows = [row('first'), row('second')];
  state.statements = [];
  state.stampFails = false;
  state.taken = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/orders/export', () => {
  it('answers the file and stamps exactly the orders in it', async () => {
    state.rows = [row('first'), row('second'), row('waiting', 'new-book')];
    const res = await post({ type: 'delivery' });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toMatch(/filename="chita-home-\d{4}-\d{2}-\d{2}\.csv"/);
    const csv = await res.text();
    expect(csv).toContain('first');
    expect(csv).not.toContain('waiting');
    expect(stamp()?.values).toContainEqual(['first', 'second']);
  });

  it('takes only orders that were never in a file, unless asked for the same file again', async () => {
    await post({ type: 'delivery' });
    expect(select()?.values).toContain(false);

    state.statements = [];
    await post({ type: 'pickup-point', again: true });
    expect(select()?.values).toContain(true);
  });

  it('gives the same file again without a new date, so two files never become one', async () => {
    expect((await post({ type: 'delivery', again: true })).status).toBe(200);
    expect(stamp()).toBeUndefined();
  });

  it('leaves out an order that another download took a moment earlier', async () => {
    state.taken = ['first'];
    const csv = await (await post({ type: 'delivery' })).text();
    expect(csv).not.toContain('first');
    expect(csv).toContain('second');

    state.taken = ['first', 'second'];
    expect((await post({ type: 'delivery' })).status).toBe(409);
  });

  it('includes pre-orders when asked, and always in a file that had them', async () => {
    state.rows = [row('waiting', 'new-book')];
    expect(await (await post({ type: 'delivery', preorders: true })).text()).toContain('waiting');
    expect(await (await post({ type: 'delivery', again: true })).text()).toContain('waiting');
  });

  it('answers 409 and stamps nothing when there is nothing to export', async () => {
    state.rows = [row('waiting', 'new-book')];
    const res = await post({ type: 'delivery' });
    expect(res.status).toBe(409);
    expect(stamp()).toBeUndefined();
  });

  it('gives no file when the orders could not be stamped', async () => {
    state.stampFails = true;
    const res = await post({ type: 'delivery' });
    expect(res.status).toBe(500);
  });

  it('refuses an unknown type, a broken body and a visitor', async () => {
    expect((await post({ type: 'plane' })).status).toBe(400);
    expect((await post(null)).status).toBe(400);
    state.admin = false;
    expect((await post({ type: 'delivery' })).status).toBe(401);
    expect(state.statements).toHaveLength(0);
  });
});
