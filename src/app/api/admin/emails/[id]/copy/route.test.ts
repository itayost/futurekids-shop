import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: true, copy: 7 as number | null, calls: [] as unknown[][] }));

vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/email-campaigns/drafts', () => ({
  copyEmail: async (...args: unknown[]) => {
    state.calls.push(args);
    return state.copy;
  },
}));

import { POST } from './route';

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (body: unknown) =>
  new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  Object.assign(state, { admin: true, copy: 7, calls: [] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/emails/[id]/copy', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await POST(req({ editor: 'abc' }), ctx('1'))).status).toBe(401);
  });

  it('refuses a bad id or editor', async () => {
    expect((await POST(req({ editor: 'abc' }), ctx('x'))).status).toBe(400);
    expect((await POST(req({ editor: 'a b' }), ctx('1'))).status).toBe(400);
    expect((await POST(req({}), ctx('1'))).status).toBe(400);
    expect((await POST(new Request('http://localhost/x', { method: 'POST', body: 'no' }), ctx('1'))).status).toBe(400);
  });

  it('answers 201 with the new id', async () => {
    const res = await POST(req({ editor: 'abc-1' }), ctx('3'));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 7 });
    expect(state.calls).toEqual([[3, 'abc-1']]);
  });

  it('answers 404 when the source is gone', async () => {
    state.copy = null;
    expect((await POST(req({ editor: 'abc' }), ctx('3'))).status).toBe(404);
  });
});
