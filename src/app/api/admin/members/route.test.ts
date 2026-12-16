import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  admin: true,
  members: [] as Record<string, unknown>[],
  optOuts: [] as Record<string, unknown>[],
  subscribers: [] as Record<string, unknown>[],
  fails: false,
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray) => {
    if (state.fails) throw new Error('db down for dana@example.com');
    const query = strings.join('?');
    if (query.includes('FROM club_members')) return state.members;
    return query.includes('FROM wa_opt_outs w') ? state.optOuts : state.subscribers;
  },
}));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));

import { GET } from './route';

beforeEach(() => {
  Object.assign(state, { admin: true, members: [], optOuts: [], subscribers: [], fails: false });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/admin/members', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await GET()).status).toBe(401);
  });

  it('answers one list of people, with numbers as numbers and dates as text', async () => {
    state.members = [
      {
        id: 'm1',
        email: 'yoav@example.com',
        name: 'יואב',
        phone: '0520000118',
        created_at: new Date('2026-12-13T10:00:00Z'),
        unsubscribed_at: null,
        cart_total: '129.00',
        cart_updated_at: new Date('2026-12-14T07:00:00Z'),
        orders_count: 2,
      },
    ];
    state.optOuts = [{ phone: '+972530000958', reason: 'button', opted_out_at: new Date('2026-11-22T10:00:00Z'), name: '', emails: [] }];

    state.subscribers = [{ id: 'wa-1', phone: '+972520000118', name: '', email: 'yoav@example.com', created_at: new Date('2026-12-13T10:00:00Z') }];

    const { people } = await (await GET()).json();
    expect(people).toEqual([
      {
        key: 'm1',
        id: 'm1',
        name: 'יואב',
        email: 'yoav@example.com',
        phone: '+972520000118',
        joinedAt: '2026-12-13T10:00:00.000Z',
        cart: { total: 129, at: '2026-12-14T07:00:00.000Z' },
        ordersCount: 2,
        whatsapp: true,
        removed: null,
      },
      expect.objectContaining({ key: '+972530000958', removed: { at: '2026-11-22T10:00:00.000Z', reason: 'button' } }),
    ]);
  });

  it('keeps customer details out of the log when it fails', async () => {
    state.fails = true;
    expect((await GET()).status).toBe(500);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('dana@example.com');
  });
});
