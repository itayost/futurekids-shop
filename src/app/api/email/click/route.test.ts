import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const store = vi.hoisted(() => ({
  buttonTarget: vi.fn(),
  recordClick: vi.fn(),
}));
vi.mock('@/lib/email-campaigns/campaigns', () => store);

import { clickUrl, withUtm } from '@/lib/email-campaigns/links';
import { GET, HEAD } from './route';

const HOME = 'https://www.kidcode.org.il/';
const TARGET = 'https://www.kidcode.org.il/shop';

function req(url: string, method = 'GET'): NextRequest {
  return new NextRequest(url, { method });
}

beforeEach(() => {
  vi.stubEnv('UNSUBSCRIBE_SECRET', 'test-secret');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
  store.buttonTarget.mockReset().mockResolvedValue(TARGET);
  store.recordClick.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('click route', () => {
  it('records the click and goes to the stored target with the UTM tags', async () => {
    const res = await GET(req(clickUrl(7, 'Dana@X.test')));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(withUtm(TARGET, 7));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(store.buttonTarget).toHaveBeenCalledWith(7);
    expect(store.recordClick).toHaveBeenCalledWith(7, 'dana@x.test');
  });

  it('ignores a target passed in the link', async () => {
    const res = await GET(req(`${clickUrl(7, 'dana@x.test')}&to=https://evil.test`));
    expect(res.headers.get('location')).toBe(withUtm(TARGET, 7));
  });

  it('goes home without recording when the signature is wrong', async () => {
    const url = new URL(clickUrl(7, 'dana@x.test'));
    url.searchParams.set('c', '8');
    const res = await GET(req(url.toString()));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(HOME);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(store.recordClick).not.toHaveBeenCalled();
    expect(store.buttonTarget).not.toHaveBeenCalled();
  });

  it('goes home without recording when the campaign is a draft or unknown', async () => {
    store.buttonTarget.mockResolvedValue(null);
    const res = await GET(req(clickUrl(7, 'dana@x.test')));
    expect(res.headers.get('location')).toBe(HOME);
    expect(store.recordClick).not.toHaveBeenCalled();
  });

  it('goes home when the stored target is not a valid URL', async () => {
    store.buttonTarget.mockResolvedValue('not a url');
    const res = await GET(req(clickUrl(7, 'dana@x.test')));
    expect(res.headers.get('location')).toBe(HOME);
    expect(store.recordClick).not.toHaveBeenCalled();
  });

  it('does not count a HEAD request', async () => {
    const res = await HEAD(req(clickUrl(7, 'dana@x.test'), 'HEAD'));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(withUtm(TARGET, 7));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(store.recordClick).not.toHaveBeenCalled();
  });

  it('still redirects when recording fails, without logging the address', async () => {
    store.recordClick.mockRejectedValue(new Error('db down for dana@x.test'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(req(clickUrl(7, 'dana@x.test')));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(withUtm(TARGET, 7));
    expect(JSON.stringify(spy.mock.calls)).not.toContain('dana@x.test');
    spy.mockRestore();
  });
});

describe('click route store failure', () => {
  it('goes home when the target lookup fails', async () => {
    store.buttonTarget.mockRejectedValue(new Error('db down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(req(clickUrl(7, 'dana@x.test')));
    expect(res.headers.get('location')).toBe(HOME);
    expect(store.recordClick).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
