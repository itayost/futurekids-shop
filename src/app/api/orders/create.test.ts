import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({ admin: false, statements: [] as string[] }));

vi.mock('@/lib/admin-auth', () => ({ isAdmin: async () => state.admin }));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray) => {
    const text = strings.join('?');
    state.statements.push(text);
    if (text.includes('INSERT INTO orders')) return [{ id: 'order-1', created_at: new Date() }];
    return [];
  },
}));

import { POST } from './route';

// An order whose total the sender chose.
const BODY = {
  firstName: 'Dana',
  lastName: 'Buyer',
  email: 'buyer@example.com',
  phone: '0501234567',
  city: 'Tel Aviv',
  address: 'Main 1',
  items: [{ productId: 'ai-book', name: 'Book', price: 1, quantity: 10 }],
  total: 1,
};

async function create() {
  const res = await POST(
    new Request('http://localhost/api/orders', { method: 'POST', body: JSON.stringify(BODY) }) as NextRequest
  );
  return res.status;
}

beforeEach(() => {
  state.admin = false;
  state.statements = [];
});

// Customers order through /api/checkout, which prices the cart itself. This
// route stores whatever total it is sent, so only the admin may use it.
describe('POST /api/orders', () => {
  it('refuses anyone but the admin and stores nothing', async () => {
    expect(await create()).toBe(401);
    expect(state.statements).toEqual([]);
  });

  it('still lets the admin create an order', async () => {
    state.admin = true;

    expect(await create()).toBe(200);
    expect(state.statements.some((s) => s.includes('INSERT INTO orders'))).toBe(true);
  });
});
