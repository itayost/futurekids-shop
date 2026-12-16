import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: true, open: null as { status: string } | null }));

vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/email-campaigns/campaigns', () => ({ openCampaign: async () => state.open }));

import { GET } from './route';

beforeEach(() => {
  Object.assign(state, { admin: true, open: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/admin/emails/attention', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await GET()).status).toBe(401);
  });

  it('is stopped only when the open campaign is paused', async () => {
    expect(await (await GET()).json()).toEqual({ stopped: false });
    state.open = { status: 'sending' };
    expect(await (await GET()).json()).toEqual({ stopped: false });
    state.open = { status: 'paused' };
    expect(await (await GET()).json()).toEqual({ stopped: true });
  });
});
