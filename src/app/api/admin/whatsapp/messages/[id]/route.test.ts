import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({ admin: true, config: null as null | { dryRun: boolean } }));
const removeMessage = vi.hoisted(() => vi.fn());
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/wa-marketing/drafts', () => ({ removeMessage }));
vi.mock('@/lib/whatsapp/config', () => ({ loadMarketingConfig: () => state.config }));

import { DELETE } from './route';

const remove = (id: string) =>
  DELETE(new Request('http://localhost/x', { method: 'DELETE' }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  state.admin = true;
  state.config = { dryRun: false };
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
    expect(removeMessage).toHaveBeenCalledWith(7, false);
  });

  it.each([[{ dryRun: true }], [null]])('holds on to an open practice send while nothing is sent for real: %j', async (config) => {
    state.config = config;
    await remove('7');
    expect(removeMessage).toHaveBeenCalledWith(7, true);
  });

  it.each(['0', 'abc', '1.5'])('refuses the id %s', async (id) => {
    expect((await remove(id)).status).toBe(400);
    expect(removeMessage).not.toHaveBeenCalled();
  });

  it('is 409 for one that went out, is being sent, or is gone', async () => {
    removeMessage.mockResolvedValue(false);
    const res = await remove('7');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'אי אפשר למחוק את ההודעה עכשיו. אולי היא כבר נשלחה, או שנמחקה במסך אחר.' });
  });

  it('says when it did not work', async () => {
    removeMessage.mockRejectedValue(new Error('db down'));
    const res = await remove('7');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'ההודעה לא נמחקה. אפשר לנסות שוב.' });
  });
});
