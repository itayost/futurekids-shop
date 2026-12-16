import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { campaignUnsubscribeUrl, clickUrl, readClick, withUtm } from './links';

beforeEach(() => {
  vi.stubEnv('UNSUBSCRIBE_SECRET', 'test-secret');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('clickUrl / readClick', () => {
  it('round-trips with the address lowercased', () => {
    const url = new URL(clickUrl(7, 'Dana@X.test'));
    expect(url.origin).toBe('https://www.kidcode.org.il');
    expect(url.pathname).toBe('/api/email/click');
    expect(readClick(url.searchParams)).toEqual({ campaignId: 7, email: 'dana@x.test' });
  });
  it('rejects a link whose campaign id was changed', () => {
    const url = new URL(clickUrl(7, 'Dana@X.test'));
    url.searchParams.set('c', '8');
    expect(readClick(url.searchParams)).toBeNull();
  });
  it('rejects a link whose address was swapped', () => {
    const url = new URL(clickUrl(7, 'a@x.test'));
    url.searchParams.set('e', Buffer.from('b@x.test').toString('base64url'));
    expect(readClick(url.searchParams)).toBeNull();
  });
  it('rejects a tampered or truncated signature', () => {
    const url = new URL(clickUrl(7, 'a@x.test'));
    const t = url.searchParams.get('t') as string;
    const flipped = (t[0] === 'a' ? 'b' : 'a') + t.slice(1);
    url.searchParams.set('t', flipped);
    expect(readClick(url.searchParams)).toBeNull();
    url.searchParams.set('t', t.slice(0, -1));
    expect(readClick(url.searchParams)).toBeNull();
  });
  it('rejects missing or malformed parameters', () => {
    expect(readClick(new URLSearchParams())).toBeNull();
    expect(readClick(new URLSearchParams('c=abc&e=x&t=y'))).toBeNull();
  });
  it('returns null when no secret is configured', () => {
    const url = new URL(clickUrl(7, 'a@x.test'));
    vi.stubEnv('UNSUBSCRIBE_SECRET', '');
    expect(readClick(url.searchParams)).toBeNull();
  });
  it('uses the configured base URL', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000');
    expect(clickUrl(1, 'a@x.test').startsWith('http://localhost:3000/')).toBe(true);
  });
  it('has a single slash before its path when the base URL ends with one', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://www.kidcode.org.il/');
    expect(clickUrl(1, 'a@x.test').startsWith('https://www.kidcode.org.il/api/email/click?')).toBe(true);
  });
});

describe('campaignUnsubscribeUrl', () => {
  it('is the member unsubscribe link plus the campaign id', () => {
    expect(campaignUnsubscribeUrl('a@x.test', 7)).toMatch(
      /\/api\/club\/unsubscribe\?e=.+&t=.+&c=7$/,
    );
  });
});

describe('withUtm', () => {
  it('adds the three parameters, keeping query and hash', () => {
    expect(withUtm('https://www.kidcode.org.il/products/riddles?x=1#top', 7)).toBe(
      'https://www.kidcode.org.il/products/riddles?x=1&utm_source=email&utm_medium=club&utm_campaign=7#top',
    );
  });
  it('replaces parameters already present', () => {
    const out = new URL(withUtm('https://a.test/?utm_source=old&utm_campaign=1', 9));
    expect(out.searchParams.getAll('utm_source')).toEqual(['email']);
    expect(out.searchParams.getAll('utm_campaign')).toEqual(['9']);
  });
});
