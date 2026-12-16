import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  admin: true,
  email: null as Record<string, unknown> | null,
  deleted: true,
  fails: false,
}));

vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/email-campaigns/drafts', () => ({
  loadEmail: async () => {
    if (state.fails) throw new Error('db down for dana@example.com');
    return state.email;
  },
  deleteDraft: async () => state.deleted,
}));
vi.mock('@/lib/email-campaigns/campaigns', () => ({
  emailResults: async (id: number) => ({ total: id }),
}));

import { DELETE, GET } from './route';

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = () => new Request('http://localhost/api/admin/emails/1');

const content = {
  name: 'n', subject: 's', preheader: '', headline: 'h', body: 'b',
  buttonLabel: '', buttonUrl: '', imageUrl: null,
};

beforeEach(() => {
  Object.assign(state, { admin: true, email: null, deleted: true, fails: false });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/admin/emails/[id]', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await GET(req(), ctx('1'))).status).toBe(401);
  });

  it('refuses a bad id', async () => {
    expect((await GET(req(), ctx('abc'))).status).toBe(400);
  });

  it('answers 404 when missing', async () => {
    const res = await GET(req(), ctx('1'));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('המייל לא נמצא.');
  });

  it('gives no results for a draft, and problems for the content', async () => {
    state.email = { id: 1, status: 'draft', content };
    const body = await (await GET(req(), ctx('1'))).json();
    expect(body.results).toBeNull();
    expect(body.email.id).toBe(1);
    expect(body.problems.length).toBeGreaterThan(0);
  });

  it('gives results once started', async () => {
    state.email = { id: 1, status: 'sending', content };
    expect((await (await GET(req(), ctx('1'))).json()).results).toEqual({ total: 1 });
  });

  it('logs a failure without any address', async () => {
    state.fails = true;
    expect((await GET(req(), ctx('1'))).status).toBe(500);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('dana@example.com');
  });
});

describe('DELETE /api/admin/emails/[id]', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await DELETE(req(), ctx('1'))).status).toBe(401);
  });

  it('refuses a bad id', async () => {
    expect((await DELETE(req(), ctx('0'))).status).toBe(400);
  });

  it('answers 204 for a draft', async () => {
    expect((await DELETE(req(), ctx('1'))).status).toBe(204);
  });

  it('answers 409 when it is not a draft', async () => {
    state.deleted = false;
    const res = await DELETE(req(), ctx('1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('אפשר למחוק רק טיוטה.');
  });
});
