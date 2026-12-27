import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from '@/test/pg';

const state = vi.hoisted(() => ({ db: null as TestDb | null, queries: 0 }));
vi.mock('@/lib/db', () => ({
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => {
    state.queries += 1;
    return state.db!.sql(strings, ...values);
  },
}));

// Next's cache, in memory: an answer goes through JSON, and expires by tag.
const cache = vi.hoisted(() => ({ entries: new Map<string, { json: string; tags: string[] }>(), broken: false }));
vi.mock('next/cache', () => ({
  unstable_cache: (load: () => Promise<unknown>, key: string[], { tags }: { tags: string[] }) => async () => {
    const id = key.join('|');
    const hit = cache.entries.get(id);
    if (hit) return JSON.parse(hit.json);
    const value = await load();
    cache.entries.set(id, { json: JSON.stringify(value), tags });
    return value;
  },
  revalidateTag: (tag: string, profile: unknown) => {
    if (cache.broken) throw new Error('cache down');
    expect(profile).toEqual({ expire: 0 });
    for (const [id, entry] of cache.entries) if (entry.tags.includes(tag)) cache.entries.delete(id);
  },
}));

import { hasWork, workChanged } from './cron-work';

const NOON = new Date('2026-12-08T10:00:30Z');
const after = (minutes: number) => new Date(NOON.getTime() + minutes * 60_000);

let sql: TestDb['sql'];
beforeAll(async () => {
  state.db = await createTestDb();
  sql = state.db.sql;
});
beforeEach(async () => {
  await state.db!.clear();
  cache.entries.clear();
  cache.broken = false;
  state.queries = 0;
});

const addReminder = (dueAt: Date | null, status = 'active') => sql`
  INSERT INTO wa_cart_sequences (order_id, phone, email, items, restore_token, consent_text, status, next_due_at)
  VALUES ('o1', '+972501111111', 'a@b.test', '[]'::jsonb, ${`${status}-${dueAt?.getTime()}`}, 'x', ${status}, ${dueAt})`;

describe('hasWork', () => {
  it('asks the database once an hour while there is nothing to do', async () => {
    for (let minute = 0; minute < 59; minute += 1) expect(await hasWork('cart-sequences', after(minute))).toBe(false);
    expect(state.queries).toBe(1);
    expect(await hasWork('cart-sequences', after(60))).toBe(false);
    expect(state.queries).toBe(2);
  });

  it('waits for the next reminder without asking again, and is due on time', async () => {
    await addReminder(after(15));
    await addReminder(after(40));
    await addReminder(after(-60), 'converted');
    expect(await hasWork('cart-sequences', NOON)).toBe(false);
    expect(await hasWork('cart-sequences', after(14))).toBe(false);
    expect(await hasWork('cart-sequences', after(15))).toBe(true);
    expect(state.queries).toBe(1);
  });

  it('sees a reminder that started after it looked, once told', async () => {
    expect(await hasWork('cart-sequences', NOON)).toBe(false);
    await addReminder(after(16));
    workChanged('cart-sequences');
    expect(await hasWork('cart-sequences', after(16))).toBe(true);
  });

  it('finds work nobody told it about in the next hour', async () => {
    expect(await hasWork('cart-sequences', NOON)).toBe(false);
    await addReminder(after(16));
    expect(await hasWork('cart-sequences', after(16))).toBe(false);
    expect(await hasWork('cart-sequences', after(60))).toBe(true);
  });

  it('keeps the jobs apart', async () => {
    await hasWork('cart-sequences', NOON);
    await hasWork('email-campaigns', NOON);
    workChanged('email-campaigns');
    state.queries = 0;
    await hasWork('cart-sequences', NOON);
    expect(state.queries).toBe(0);
    await hasWork('email-campaigns', NOON);
    expect(state.queries).toBe(1);
  });

  it.each([
    ['draft', 'queued', false],
    ['sending', 'queued', true],
    ['paused', 'queued', false],
    ['paused', 'sending', true],
    ['done', 'sent', false],
  ])('email: a %s campaign with a %s person is work: %s', async (campaign, person, expected) => {
    await sql`INSERT INTO email_campaigns (status) VALUES (${campaign})`;
    await sql`INSERT INTO email_campaign_recipients (campaign_id, email, status) VALUES (1, 'a@b.test', ${person})`;
    expect(await hasWork('email-campaigns', NOON)).toBe(expected);
  });

  it.each([
    ['sending', 'queued', true],
    ['paused', 'queued', false],
    ['paused', 'sending', true],
    ['done', 'sent', false],
    ['done', 'queued', true],
  ])('WhatsApp: a %s campaign with a %s person is work: %s', async (campaign, person, expected) => {
    await sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES ('t1', 'T', 'b', false, 'approved')`;
    await sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (1, ${campaign}, false)`;
    await sql`INSERT INTO campaign_recipients (campaign_id, phone, status) VALUES (1, '+972501111111', ${person})`;
    expect(await hasWork('whatsapp-campaigns', NOON)).toBe(expected);
  });
});

describe('workChanged', () => {
  it('does not throw when the cache is down', () => {
    cache.broken = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => workChanged('email-campaigns')).not.toThrow();
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
