import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_PAGES,
  bouncedAddresses,
  fetchBouncedAddresses,
  insertBounces,
  parseAddresses,
  shopDomain,
} from './load-email-bounces.mjs';

// The shop sends as EMAIL_FROM; the Resend team also sends for other domains.
const SHOP = 'kidcode.test';
const SHOP_FROM = 'KidCode <club@kidcode.test>';

const db: { current: null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>> } = { current: null };

describe('parseAddresses', () => {
  it('lowercases and trims', () => {
    expect(parseAddresses(['  Dana@Example.TEST ', 'ron@example.test'])).toEqual([
      'dana@example.test',
      'ron@example.test',
    ]);
  });

  it('takes the address from inside angle brackets', () => {
    expect(parseAddresses(['Dana <Dana@X.test>', 'plain@x.test', 'Dana@x.test'])).toEqual(['dana@x.test', 'plain@x.test']);
  });

  it('drops lines without an @', () => {
    expect(parseAddresses(['email', '', '   ', 'not-an-address', 'a@b.test'])).toEqual(['a@b.test']);
  });

  it('removes duplicates, also when they differ in case or spaces', () => {
    expect(parseAddresses(['a@b.test', 'A@B.test', ' a@b.test '])).toEqual(['a@b.test']);
  });
});

describe('bouncedAddresses', () => {
  it('takes every recipient of the emails whose last event is bounced', () => {
    const data = [
      { id: '1', to: ['A@x.test'], last_event: 'bounced' },
      { id: '2', to: ['b@x.test'], last_event: 'delivered' },
      { id: '3', to: ['c@x.test', 'd@x.test'], last_event: 'bounced' },
      { id: '4', to: null, last_event: 'bounced' },
    ];
    expect(bouncedAddresses(data)).toEqual(['a@x.test', 'c@x.test', 'd@x.test']);
  });

  it('reads a recipient written as a display name and an address', () => {
    expect(bouncedAddresses([{ id: '1', to: ['Dana <Dana@X.test>'], last_event: 'bounced' }])).toEqual(['dana@x.test']);
  });

  it('does not return an address whose newer email was delivered, opened or clicked, even if an older one bounced', () => {
    for (const newer of ['delivered', 'opened', 'clicked']) {
      const data = [
        { id: '2', to: ['a@x.test'], last_event: newer },
        { id: '1', to: ['A@x.test'], last_event: 'bounced' },
      ];
      expect(bouncedAddresses(data)).toEqual([]);
    }
  });

  it('returns an address whose newer email bounced and older one was delivered', () => {
    const data = [
      { id: '2', to: ['a@x.test'], last_event: 'bounced' },
      { id: '1', to: ['a@x.test'], last_event: 'delivered' },
    ];
    expect(bouncedAddresses(data)).toEqual(['a@x.test']);
  });

  it('skips events that decide nothing and looks at the next older email', () => {
    const data = [
      { id: '3', to: ['a@x.test'], last_event: 'sent' },
      { id: '2', to: ['a@x.test'], last_event: 'delivery_delayed' },
      { id: '1', to: ['a@x.test'], last_event: 'bounced' },
    ];
    expect(bouncedAddresses(data)).toEqual(['a@x.test']);
  });
});

describe('shopDomain', () => {
  it('reads the lowercased domain of EMAIL_FROM, bare or with a display name', () => {
    expect(shopDomain({ EMAIL_FROM: 'club@KidCode.test' })).toBe(SHOP);
    expect(shopDomain({ EMAIL_FROM: SHOP_FROM })).toBe(SHOP);
  });

  it('stops with an error when EMAIL_FROM is missing or has no domain', () => {
    for (const env of [{}, { EMAIL_FROM: '' }, { EMAIL_FROM: 'club' }, { EMAIL_FROM: 'club@' }]) {
      expect(() => shopDomain(env)).toThrow(/EMAIL_FROM/);
    }
  });
});

describe('fetchBouncedAddresses', () => {
  // An email without its own `from` is one the shop sent.
  const fromShop = (email: unknown) =>
    typeof email === 'object' && email !== null && !('from' in email) ? { from: SHOP_FROM, ...email } : email;
  const page = (data: unknown[], hasMore: boolean) =>
    new Response(JSON.stringify({ object: 'list', has_more: hasMore, data: data.map(fromShop) }), { status: 200 });

  it('pages with the last id as the cursor until there are no more, and sends the key', async () => {
    const calls: { url: string; auth: string | null }[] = [];
    const pages = [
      page([{ id: 'e1', to: ['a@x.test'], last_event: 'bounced' }, { id: 'e2', to: ['b@x.test'], last_event: 'sent' }], true),
      page([{ id: 'e3', to: ['c@x.test'], last_event: 'bounced' }], false),
    ];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, auth: new Headers(init.headers).get('Authorization') });
      return pages.shift()!;
    }) as unknown as typeof fetch;

    const result = await fetchBouncedAddresses({ apiKey: 'test-key', ownDomain: SHOP, fetchImpl, sleep: async () => {} });

    expect(result).toEqual({ read: 3, fromShop: 3, addresses: ['a@x.test', 'c@x.test'] });
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://api.resend.com/emails?limit=100');
    expect(calls[1].url).toBe('https://api.resend.com/emails?limit=100&after=e2');
    expect(calls[0].auth).toBe('Bearer test-key');
  });

  it('lets a newer delivered email on an earlier page outweigh an older bounce on the next page', async () => {
    const pages = [
      page([{ id: 'e2', to: ['a@x.test'], last_event: 'delivered' }], true),
      page([{ id: 'e1', to: ['a@x.test'], last_event: 'bounced' }, { id: 'e0', to: ['b@x.test'], last_event: 'bounced' }], false),
    ];
    const fetchImpl = (async () => pages.shift()!) as unknown as typeof fetch;
    const result = await fetchBouncedAddresses({ apiKey: 'test-key', ownDomain: SHOP, fetchImpl, sleep: async () => {} });
    expect(result.addresses).toEqual(['b@x.test']);
  });

  it('decides only by the emails the shop sent: another domain in the team neither suppresses nor keeps', async () => {
    const pages = [
      page(
        [
          { id: 'e5', to: ['a@x.test'], last_event: 'delivered', from: 'Other <news@other-client.test>' },
          { id: 'e4', to: ['a@x.test'], last_event: 'bounced' },
          { id: 'e3', to: ['b@x.test'], last_event: 'bounced', from: 'news@other-client.test' },
          { id: 'e2', to: ['c@x.test'], last_event: 'bounced', from: 'news@notkidcode.test' },
          { id: 'e1', to: ['d@x.test'], last_event: 'bounced', from: 'news@mail.kidcode.test' },
          { id: 'e0', to: ['e@x.test'], last_event: 'bounced', from: null },
        ],
        false,
      ),
    ];
    const fetchImpl = (async () => pages.shift()!) as unknown as typeof fetch;
    const result = await fetchBouncedAddresses({ apiKey: 'test-key', ownDomain: SHOP, fetchImpl, sleep: async () => {} });
    expect(result).toEqual({ read: 6, fromShop: 1, addresses: ['a@x.test'] });
  });

  it('refuses to read anything without the shop domain', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return page([], false);
    }) as unknown as typeof fetch;
    for (const ownDomain of [undefined, '', '  ']) {
      const error = await fetchBouncedAddresses({ apiKey: 'test-key', ownDomain, fetchImpl, sleep: async () => {} }).catch(
        (e: Error) => e,
      );
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/sender domain/);
    }
    expect(calls).toBe(0);
  });

  it('waits and tries the same page again after a 429', async () => {
    const waits: number[] = [];
    const answers = [
      new Response('{}', { status: 429, headers: { 'retry-after': '2' } }),
      page([{ id: 'e1', to: ['a@x.test'], last_event: 'bounced' }], false),
    ];
    const fetchImpl = (async () => answers.shift()!) as unknown as typeof fetch;
    const result = await fetchBouncedAddresses({
      apiKey: 'test-key',
      ownDomain: SHOP,
      fetchImpl,
      sleep: async (ms: number) => void waits.push(ms),
    });
    expect(result.addresses).toEqual(['a@x.test']);
    expect(waits).toContain(2000);
  });

  // A pager that never stops would hang the run: past this many calls the stub fails instead.
  const RUNAWAY = 1010;

  /** Runs the pager over `answers` (one per call) and returns what it threw, or null. */
  async function failure(answers: () => Response): Promise<Error | null> {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls > RUNAWAY) throw new Error('runaway pager');
      return answers();
    }) as unknown as typeof fetch;
    return fetchBouncedAddresses({ apiKey: 'secret-key', ownDomain: SHOP, fetchImpl, sleep: async () => {} }).then(
      () => null,
      (e: Error) => e,
    );
  }

  const expectClean = (error: Error | null) => {
    expect(error).toBeInstanceOf(Error);
    expect(error!.message).not.toContain('@');
    expect(error!.message).not.toContain('secret-key');
  };

  it('stops with an error when more pages are promised but the page has no cursor', async () => {
    for (const data of [[], [{ to: ['a@x.test'], last_event: 'bounced' }], [{ id: '', to: ['a@x.test'], last_event: 'bounced' }]]) {
      const error = await failure(() => page(data, true));
      expectClean(error);
      expect(error!.message).toMatch(/cursor/);
    }
  });

  it('stops with an error when the next cursor is the one it already used', async () => {
    let calls = 0;
    const error = await failure(() => {
      calls += 1;
      return page([{ id: 'same', to: ['a@x.test'], last_event: 'bounced' }], true);
    });
    expectClean(error);
    expect(error!.message).toMatch(/cursor/);
    expect(calls).toBe(2);
  });

  it('stops with an error past the most pages it reads', async () => {
    expect(MAX_PAGES).toBe(1000);
    let calls = 0;
    const error = await failure(() => {
      calls += 1;
      return page([{ id: `e${calls}`, to: [`p${calls}@x.test`], last_event: 'delivered' }], true);
    });
    expectClean(error);
    expect(error!.message).toMatch(/1000 pages/);
    expect(calls).toBe(MAX_PAGES);
  });

  it('refuses to decide when the first page comes oldest first', async () => {
    const error = await failure(() =>
      page(
        [
          { id: 'e1', to: ['a@x.test'], last_event: 'bounced', created_at: '2026-01-01 10:00:00.000000+00' },
          { id: 'e2', to: ['b@x.test'], last_event: 'sent' },
          { id: 'e3', to: ['a@x.test'], last_event: 'delivered', created_at: '2026-03-01 10:00:00.000000+00' },
        ],
        false,
      ),
    );
    expectClean(error);
    expect(error!.message).toBe('Resend returned oldest first; refusing to decide');
  });

  it('reads a first page that comes newest first, and one with fewer than two dated emails', async () => {
    const newestFirst = [
      { id: 'e3', to: ['a@x.test'], last_event: 'bounced', created_at: '2026-03-01 10:00:00.000000+00' },
      { id: 'e1', to: ['b@x.test'], last_event: 'bounced', created_at: '2026-01-01 10:00:00.000000+00' },
    ];
    expect(await failure(() => page(newestFirst, false))).toBeNull();
    const oneDated = [
      { id: 'e1', to: ['a@x.test'], last_event: 'bounced', created_at: '2026-01-01 10:00:00.000000+00' },
      { id: 'e2', to: ['b@x.test'], last_event: 'bounced' },
    ];
    expect(await failure(() => page(oneDated, false))).toBeNull();
  });

  it('fails without echoing the key or any address when Resend refuses', async () => {
    const fetchImpl = (async () => new Response('{"message":"nope a@x.test"}', { status: 401 })) as unknown as typeof fetch;
    const error = await fetchBouncedAddresses({ apiKey: 'secret-key', ownDomain: SHOP, fetchImpl, sleep: async () => {} }).catch(
      (e: Error) => e,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Resend answered 401');
  });
});

describe('insertBounces', () => {
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v);

  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
  });

  it('stores each address with source backfill and counts what was new', async () => {
    const inserted = await insertBounces(sql, ['a@x.test', 'b@x.test']);
    expect(inserted).toBe(2);
    expect(await sql`SELECT email, source FROM email_bounces ORDER BY email`).toEqual([
      { email: 'a@x.test', source: 'backfill' },
      { email: 'b@x.test', source: 'backfill' },
    ]);
  });

  it('leaves an address that is already there, with its source, and counts only the new ones', async () => {
    await sql`INSERT INTO email_bounces (email, source) VALUES (${'a@x.test'}, ${'resend-webhook'})`;
    const inserted = await insertBounces(sql, ['a@x.test', 'c@x.test']);
    expect(inserted).toBe(1);
    expect(await sql`SELECT email, source FROM email_bounces ORDER BY email`).toEqual([
      { email: 'a@x.test', source: 'resend-webhook' },
      { email: 'c@x.test', source: 'backfill' },
    ]);
  });

  it('does nothing for an empty list', async () => {
    expect(await insertBounces(sql, [])).toBe(0);
  });
});
