import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bouncedAddresses,
  fetchBouncedAddresses,
  insertBounces,
  parseAddresses,
} from './load-email-bounces.mjs';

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

describe('fetchBouncedAddresses', () => {
  const page = (data: unknown[], hasMore: boolean) =>
    new Response(JSON.stringify({ object: 'list', has_more: hasMore, data }), { status: 200 });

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

    const result = await fetchBouncedAddresses({ apiKey: 'test-key', fetchImpl, sleep: async () => {} });

    expect(result).toEqual({ read: 3, addresses: ['a@x.test', 'c@x.test'] });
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
    const result = await fetchBouncedAddresses({ apiKey: 'test-key', fetchImpl, sleep: async () => {} });
    expect(result.addresses).toEqual(['b@x.test']);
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
      fetchImpl,
      sleep: async (ms: number) => void waits.push(ms),
    });
    expect(result.addresses).toEqual(['a@x.test']);
    expect(waits).toContain(2000);
  });

  it('fails without echoing the key or any address when Resend refuses', async () => {
    const fetchImpl = (async () => new Response('{"message":"nope a@x.test"}', { status: 401 })) as unknown as typeof fetch;
    const error = await fetchBouncedAddresses({ apiKey: 'secret-key', fetchImpl, sleep: async () => {} }).catch(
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
