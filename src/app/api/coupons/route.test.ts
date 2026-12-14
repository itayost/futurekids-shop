import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  admin: true,
  statements: [] as { text: string; values: unknown[] }[],
  rows: [] as Record<string, unknown>[],
  error: null as unknown,
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    state.statements.push({ text: strings.join('?'), values });
    if (state.error) throw state.error;
    return state.rows;
  },
}));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));

import { DELETE, GET, PATCH, POST, PUT } from './route';

const ROW = {
  id: 'c1',
  code: 'GIFT10',
  discount_type: 'percent',
  discount_value: '10',
  min_subtotal: '150.00',
  max_uses: null,
  used_count: 0,
  active: true,
  expires_at: new Date('2026-12-31T00:00:00Z'),
  created_at: new Date('2026-12-14T00:00:00Z'),
};
const COUPON = { ...ROW, discount_value: 10, min_subtotal: 150, expires_at: '2026-12-31T00:00:00.000Z', created_at: undefined };
const TERMS = { discount_type: 'percent', discount_value: '10', min_subtotal: '150', max_uses: '', expires_at: '2026-12-31' };

const send = (handler: (request: NextRequest) => Promise<Response>, method: string, body?: unknown, query = '') =>
  handler(
    new Request(`http://localhost/api/coupons${query}`, {
      method,
      body: typeof body === 'string' ? body : body && JSON.stringify(body),
    } as RequestInit) as NextRequest
  );

beforeEach(() => {
  Object.assign(state, { admin: true, statements: [], rows: [ROW], error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

it('is for the admin only', async () => {
  state.admin = false;
  const answers = await Promise.all([
    GET(),
    send(POST, 'POST', { code: 'A', ...TERMS }),
    send(PUT, 'PUT', { id: 'c1', ...TERMS }),
    send(PATCH, 'PATCH', { id: 'c1', active: false }),
    send(DELETE, 'DELETE', undefined, '?id=c1'),
  ]);
  expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401, 401, 401]);
  expect(state.statements).toEqual([]);
});

it('lists coupons with numbers as numbers', async () => {
  const { coupons } = await (await GET()).json();
  expect(coupons).toEqual([{ ...COUPON }].map(({ created_at: _, ...coupon }) => coupon));
});

describe('creating', () => {
  it('saves what was typed, in capitals', async () => {
    const answer = await send(POST, 'POST', { code: ' gift10 ', ...TERMS });
    expect(answer.status).toBe(200);
    expect((await answer.json()).coupon).toMatchObject({ id: 'c1', discount_value: 10 });
    expect(state.statements[0].values).toEqual(['GIFT10', 'percent', 10, 150, null, '2026-12-31']);
  });

  it.each([{ code: 'GIFT 10' }, { discount_value: '0' }, { expires_at: 'tomorrow' }])('refuses %j without touching the database', async (wrong) => {
    const answer = await send(POST, 'POST', { code: 'GIFT10', ...TERMS, ...wrong });
    expect(answer.status).toBe(400);
    expect((await answer.json()).error).toBeTruthy();
    expect(state.statements).toEqual([]);
  });

  it('refuses a body that is not JSON', async () => {
    expect((await send(POST, 'POST', 'nope')).status).toBe(400);
  });

  it('tells a code that is taken from a failure', async () => {
    state.error = Object.assign(new Error('duplicate'), { code: '23505' });
    expect((await send(POST, 'POST', { code: 'GIFT10', ...TERMS })).status).toBe(409);
    state.error = new Error('db down');
    expect((await send(POST, 'POST', { code: 'GIFT10', ...TERMS })).status).toBe(500);
  });
});

describe('editing', () => {
  it('changes the terms and leaves the code, the uses and the switch', async () => {
    const answer = await send(PUT, 'PUT', { id: 'c1', code: 'OTHER', active: false, used_count: 0, ...TERMS });
    expect(answer.status).toBe(200);
    const [{ text, values }] = state.statements;
    expect(values).toEqual(['percent', 10, 150, null, '2026-12-31', 'c1']);
    expect(text).not.toMatch(/code =|active =|used_count =/);
  });

  it('answers 404 for a coupon that is gone, and 400 for wrong terms', async () => {
    state.rows = [];
    expect((await send(PUT, 'PUT', { id: 'c1', ...TERMS })).status).toBe(404);
    expect((await send(PUT, 'PUT', { id: 'c1', ...TERMS, max_uses: 'x' })).status).toBe(400);
    expect((await send(PUT, 'PUT', TERMS)).status).toBe(400);
  });
});

describe('the switch and deleting', () => {
  it('turns a coupon off', async () => {
    expect((await send(PATCH, 'PATCH', { id: 'c1', active: false })).status).toBe(200);
    expect(state.statements[0].values).toEqual([false, 'c1']);
    expect((await send(PATCH, 'PATCH', { id: 'c1', active: 'no' })).status).toBe(400);
  });

  it('deletes by id', async () => {
    expect((await send(DELETE, 'DELETE', undefined, '?id=c1')).status).toBe(200);
    expect((await send(DELETE, 'DELETE')).status).toBe(400);
  });
});
