import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({ admin: true }));
const removeMessage = vi.hoisted(() => vi.fn());
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/wa-marketing/drafts', () => ({ removeMessage }));

import { DELETE } from './route';

const remove = (id: string) =>
  DELETE(new Request('http://localhost/x', { method: 'DELETE' }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  state.admin = true;
  removeMessage.mockReset().mockResolvedValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('DELETE /api/admin/whatsapp/messages/[id]', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await remove('7')).status).toBe(401);
    expect(removeMessage).not.toHaveBeenCalled();
  });

  it('removes a message that never went out', async () => {
    expect((await remove('7')).status).toBe(200);
    expect(removeMessage).toHaveBeenCalledWith(7);
  });

  it.each(['0', 'abc', '1.5'])('refuses the id %s', async (id) => {
    expect((await remove(id)).status).toBe(400);
    expect(removeMessage).not.toHaveBeenCalled();
  });

  it('is 409 for one that went out, is being sent, or is gone', async () => {
    removeMessage.mockResolvedValue(false);
    const res = await remove('7');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'אי אפשר למחוק את ההודעה: היא כבר נשלחה, או שנמחקה קודם.' });
  });

  it('says when it did not work', async () => {
    removeMessage.mockRejectedValue(new Error('db down'));
    const res = await remove('7');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'ההודעה לא נמחקה. אפשר לנסות שוב.' });
  });
});
