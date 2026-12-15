import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import { isOptedOutSince } from './opt-out-store';

const PHONE = '+972501234567';
const CHECKOUT = new Date('2026-12-15T10:00:00Z');

const optOutAt = (at: string) =>
  db.current!.sql`INSERT INTO wa_opt_outs (phone, reason, opted_out_at) VALUES (${PHONE}, 'reply', ${at}::timestamptz)`;

beforeAll(async () => {
  const { createTestDb } = await import('@/test/pg');
  db.current = await createTestDb();
});
beforeEach(async () => {
  await db.current!.clear();
});

describe('isOptedOutSince', () => {
  it('counts an opt-out made after the checkout', async () => {
    await optOutAt('2026-12-15T11:00:00Z');
    expect(await isOptedOutSince(PHONE, CHECKOUT)).toBe(true);
  });

  it('counts an opt-out made at the same moment as the checkout', async () => {
    await optOutAt('2026-12-15T10:00:00Z');
    expect(await isOptedOutSince(PHONE, CHECKOUT)).toBe(true);
  });

  it('ignores an opt-out made before the checkout, where the reminders were asked for again', async () => {
    await optOutAt('2026-11-01T10:00:00Z');
    expect(await isOptedOutSince(PHONE, CHECKOUT)).toBe(false);
  });

  it('is false for a number that never opted out', async () => {
    expect(await isOptedOutSince(PHONE, CHECKOUT)).toBe(false);
  });
});
