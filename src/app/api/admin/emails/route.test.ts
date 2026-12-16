import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: true, fails: false }));

vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/email-campaigns/drafts', () => ({
  listEmails: async () => {
    if (state.fails) throw new Error('db down for dana@example.com');
    return [{ id: 1, name: 'א' }];
  },
}));
vi.mock('@/lib/email-campaigns/campaigns', () => ({
  countAudiences: async () => ({ all: 10, nonBuyers: 4 }),
}));
const shop = vi.hoisted(() => ({ asks: [] as unknown[] }));
vi.mock('@/lib/email-campaigns/shop', () => ({
  isSenderReady: (options: { real: boolean }) => {
    shop.asks.push(options);
    return false;
  },
}));
vi.mock('@/lib/quiet-hours', () => ({ isQuietHours: () => true }));

import { GET } from './route';

beforeEach(() => {
  Object.assign(state, { admin: true, fails: false });
  shop.asks = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/admin/emails', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await GET()).status).toBe(401);
  });

  it('answers the list with audiences and the sending state', async () => {
    const body = await (await GET()).json();
    expect(body).toEqual({
      emails: [{ id: 1, name: 'א' }],
      audiences: { all: 10, nonBuyers: 4 },
      dryRun: true,
      batchSize: 100,
      quiet: true,
      senderReady: false,
    });
    // The flag says whether a real send can go.
    expect(shop.asks).toEqual([{ real: true }]);
  });

  it('logs a failure without any address', async () => {
    state.fails = true;
    const res = await GET();
    expect(res.status).toBe(500);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('dana@example.com');
  });
});
