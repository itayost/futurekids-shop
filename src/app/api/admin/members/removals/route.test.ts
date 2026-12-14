import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: true }));
const removeFromMarketing = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('@/lib/marketing-removal', () => ({ removeFromMarketing }));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));

import { POST } from './route';

const post = (body: string) => POST(new Request('http://localhost/api/admin/members/removals', { method: 'POST', body }));

beforeEach(() => {
  state.admin = true;
  removeFromMarketing.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/members/removals', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await post('{"address":"dana@example.com"}')).status).toBe(401);
    expect(removeFromMarketing).not.toHaveBeenCalled();
  });

  it('removes an email or a number, however it was typed', async () => {
    expect((await post('{"address":" Dana@Example.com "}')).status).toBe(200);
    expect((await post('{"address":"050-000-0034"}')).status).toBe(200);
    expect(removeFromMarketing.mock.calls).toEqual([
      [{ kind: 'email', value: 'dana@example.com' }],
      [{ kind: 'phone', value: '+972500000034' }],
    ]);
  });

  it.each(['{"address":"דנה"}', '{"address":5}', '{}', 'null', 'not json'])('refuses %s', async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(removeFromMarketing).not.toHaveBeenCalled();
  });

  it('says when it did not work, without customer details in the log', async () => {
    removeFromMarketing.mockRejectedValueOnce(new Error('failed for dana@example.com'));
    expect((await post('{"address":"dana@example.com"}')).status).toBe(500);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('dana@example.com');
  });
});
