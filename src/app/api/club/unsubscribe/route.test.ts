import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  unsubscribeEmailFromClub: vi.fn(),
  recordUnsubscribe: vi.fn(),
}));
vi.mock('@/lib/club-unsubscribe', () => ({
  unsubscribeEmailFromClub: mocks.unsubscribeEmailFromClub,
}));
vi.mock('@/lib/email-campaigns/campaigns', () => ({
  recordUnsubscribe: mocks.recordUnsubscribe,
}));

import { buildUnsubscribeUrl } from '@/lib/unsubscribe';
import { GET, POST } from './route';

function link(extra = ''): string {
  return `${buildUnsubscribeUrl('Dana@X.test')}${extra}`;
}

beforeEach(() => {
  vi.stubEnv('UNSUBSCRIBE_SECRET', 'test-secret');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
  mocks.unsubscribeEmailFromClub.mockReset().mockResolvedValue(undefined);
  mocks.recordUnsubscribe.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('unsubscribe route', () => {
  it('marks the campaign row when the link carries c', async () => {
    const res = await GET(new NextRequest(link('&c=7')));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(mocks.unsubscribeEmailFromClub).toHaveBeenCalledWith('dana@x.test');
    expect(mocks.recordUnsubscribe).toHaveBeenCalledWith(7, 'dana@x.test');
  });

  it('marks the campaign row on a one-click POST too', async () => {
    const res = await POST(new NextRequest(link('&c=7'), { method: 'POST' }));
    expect(res.status).toBe(200);
    expect(mocks.recordUnsubscribe).toHaveBeenCalledWith(7, 'dana@x.test');
  });

  it('works as before without c', async () => {
    const res = await GET(new NextRequest(link()));
    expect(res.status).toBe(200);
    expect(mocks.unsubscribeEmailFromClub).toHaveBeenCalled();
    expect(mocks.recordUnsubscribe).not.toHaveBeenCalled();
  });

  it.each(['abc', '-1', '1.5', '', '99999999999999999999'])(
    'ignores c=%s that is not a safe whole number',
    async (c) => {
      const res = await GET(new NextRequest(link(`&c=${c}`)));
      expect(res.status).toBe(200);
      expect(mocks.recordUnsubscribe).not.toHaveBeenCalled();
    },
  );

  it('still shows the success page when the campaign mark fails', async () => {
    mocks.recordUnsubscribe.mockRejectedValue(new Error('db down for dana@x.test'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(new NextRequest(link('&c=7')));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('הוסרת מרשימת התפוצה');
    expect(JSON.stringify(spy.mock.calls)).not.toContain('dana@x.test');
    spy.mockRestore();
  });

  it('keeps the 400 page for a bad signature and does not count', async () => {
    const res = await GET(new NextRequest(link('&c=7').replace(/t=[0-9a-f]+/, 't=bad')));
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(mocks.unsubscribeEmailFromClub).not.toHaveBeenCalled();
    expect(mocks.recordUnsubscribe).not.toHaveBeenCalled();
  });

  it('keeps the 500 page when the club update fails, without logging the address', async () => {
    mocks.unsubscribeEmailFromClub.mockRejectedValue(new Error('boom dana@x.test'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(new NextRequest(link('&c=7')));
    expect(res.status).toBe(500);
    expect(mocks.recordUnsubscribe).not.toHaveBeenCalled();
    expect(JSON.stringify(spy.mock.calls)).not.toContain('dana@x.test');
    spy.mockRestore();
  });
});
