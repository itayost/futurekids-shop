import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { aMessage, aSend } from '@/components/admin/whatsapp/testing';

const state = vi.hoisted(() => ({ admin: true, config: null as null | { dryRun: boolean } }));
const store = vi.hoisted(() => ({ listMessages: vi.fn(), listCampaigns: vi.fn() }));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/whatsapp/config', () => ({ loadMarketingConfig: () => state.config }));
vi.mock('@/lib/wa-marketing/messages', () => ({ listMessages: store.listMessages }));
vi.mock('@/lib/wa-marketing/campaigns', () => ({ listCampaigns: store.listCampaigns }));

import { GET } from './route';

beforeEach(() => {
  state.admin = true;
  state.config = { dryRun: false };
  store.listMessages.mockReset().mockResolvedValue([aMessage(1), aMessage(2, { status: 'rejected' })]);
  store.listCampaigns.mockReset().mockResolvedValue([aSend(5, 1, { status: 'paused' })]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/admin/whatsapp/attention', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await GET()).status).toBe(401);
    expect(store.listMessages).not.toHaveBeenCalled();
  });

  it('says how many messages wait, and that a send stopped', async () => {
    expect(await (await GET()).json()).toEqual({ waiting: 2, stopped: true });
  });

  it('has nothing to say, and reads nothing, while WhatsApp is not set up', async () => {
    state.config = null;
    expect(await (await GET()).json()).toEqual({ waiting: 0, stopped: false });
    expect(store.listMessages).not.toHaveBeenCalled();
  });

  it('is 500 when the database fails', async () => {
    store.listMessages.mockRejectedValue(new Error('db down'));
    expect((await GET()).status).toBe(500);
  });
});
