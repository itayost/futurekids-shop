import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: true, result: null as unknown, fails: false, calls: [] as unknown[] }));

vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/email-campaigns/campaigns', () => ({
  resumeCampaign: async (id: number) => {
    state.calls.push(id);
    if (state.fails) throw new Error('db down');
    return state.result;
  },
}));

const changed = vi.hoisted(() => ({ jobs: [] as string[] }));
vi.mock('@/lib/cron-work', () => ({ workChanged: (job: string) => changed.jobs.push(job) }));

import { POST } from './route';

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = () => new Request('http://localhost/api/admin/emails/1/resume', { method: 'POST' });

beforeEach(() => {
  changed.jobs = [];
  Object.assign(state, { admin: true, result: null, fails: false, calls: [] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/emails/[id]/resume', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await POST(req(), ctx('1'))).status).toBe(401);
    expect(state.calls).toHaveLength(0);
  });

  it('refuses a bad id', async () => {
    expect((await POST(req(), ctx('abc'))).status).toBe(400);
  });

  it('answers 409 when there is nothing to do', async () => {
    state.result = false;
    expect((await POST(req(), ctx('1'))).status).toBe(409);
  });

  it('answers 200 on success', async () => {
    state.result = true;
    const res = await POST(req(), ctx('1'));
    expect(res.status).toBe(200);
    expect(state.calls).toEqual([1]);
    expect(await res.json()).toEqual({ ok: true });
    expect(changed.jobs).toEqual(['email-campaigns']);
  });

  it('answers 500 on a store error', async () => {
    state.fails = true;
    const res = await POST(req(), ctx('1'));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('שגיאה, כדאי לנסות שוב.');
  });
});
