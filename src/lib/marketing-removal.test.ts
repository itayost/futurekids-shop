import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
  failOnce: null as string | null,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => {
    if (db.failOnce !== null && s.join('?').includes(db.failOnce)) {
      db.failOnce = null;
      return Promise.reject(new Error('db down'));
    }
    return db.current!.sql(s, ...v);
  },
}));

import { saveSubscriber } from '@/lib/wa-marketing/subscribers';
import { removeFromMarketing } from './marketing-removal';

const PHONE = '+972501234567';
const OTHER = '+972502222222';

const sql = (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v);
const byPhone = (value = PHONE) => removeFromMarketing({ kind: 'phone', value });
const byEmail = (value: string) => removeFromMarketing({ kind: 'email', value });

const join = (email: string, phone = PHONE) => saveSubscriber({ phone, firstName: 'דנה', email });
const addOrder = (phone: string, email: string) => sql`INSERT INTO orders (phone, email) VALUES (${phone}, ${email})`;
const addSequence = (phone: string, email: string, status = 'active') =>
  sql`INSERT INTO wa_cart_sequences (order_id, phone, email, items, restore_token, consent_text, status)
      VALUES ('o1', ${phone}, ${email}, '[]'::jsonb, ${phone + email + status}, 'c', ${status})`;

const optOuts = () => sql`SELECT phone, reason, raw_message FROM wa_opt_outs ORDER BY phone`;
const removedPhones = async () => (await optOuts()).map((row) => row.phone);
const unsubscribed = async () =>
  (await sql`SELECT email FROM club_members WHERE unsubscribed_at IS NOT NULL ORDER BY email`).map((row) => row.email);
const sequences = async () => (await sql`SELECT status FROM wa_cart_sequences ORDER BY id`).map((row) => row.status);

beforeAll(async () => {
  const { createTestDb } = await import('@/test/pg');
  db.current = await createTestDb();
});
beforeEach(async () => {
  db.failOnce = null;
  await db.current!.clear();
});

describe('removing by number', () => {
  it('opts it out, stops its reminder, and unsubscribes every email known for it', async () => {
    await join('old@example.test');
    await join('new@example.test');
    await addSequence(PHONE, 'Cart@example.test', 'done');
    await addSequence(PHONE, 'cart@example.test');
    await addOrder('050-123-4567', ' Order@example.test');
    await join('ron@example.test', OTHER);
    await addSequence(OTHER, 'ron@example.test');

    await byPhone();

    expect(await optOuts()).toEqual([{ phone: PHONE, reason: 'admin', raw_message: '' }]);
    expect(await unsubscribed()).toEqual([
      'cart@example.test',
      'new@example.test',
      'old@example.test',
      'order@example.test',
    ]);
    expect(await sequences()).toEqual(['done', 'opted_out', 'active']);
  });

  it('works for a number nobody knows', async () => {
    await byPhone();
    expect(await removedPhones()).toEqual([PHONE]);
    expect(await unsubscribed()).toEqual([]);
  });

  it('keeps the first opt-out as it was, and still stops the reminder and the emails', async () => {
    await join('dana@example.test');
    await sql`INSERT INTO wa_opt_outs (phone, reason, raw_message) VALUES (${PHONE}, 'reply', 'הסר')`;
    await addSequence(PHONE, 'dana@example.test');

    await byPhone();

    expect(await optOuts()).toEqual([{ phone: PHONE, reason: 'reply', raw_message: 'הסר' }]);
    expect(await unsubscribed()).toEqual(['dana@example.test']);
    expect(await sequences()).toEqual(['opted_out']);
  });

  it.each(['UPDATE wa_cart_sequences', 'SELECT LOWER(TRIM(email))', 'INSERT INTO club_members'])(
    'records the opt-out first, reports a later failure (%s), and a second try finishes',
    async (failing) => {
      await join('dana@example.test');
      await addSequence(PHONE, 'dana@example.test');
      db.failOnce = failing;
      await expect(byPhone()).rejects.toThrow('db down');
      expect(await removedPhones()).toEqual([PHONE]);

      await byPhone();
      expect(await unsubscribed()).toEqual(['dana@example.test']);
      expect(await sequences()).toEqual(['opted_out']);
    }
  );

  it('changes nothing when the opt-out itself cannot be written', async () => {
    await join('dana@example.test');
    await addSequence(PHONE, 'dana@example.test');
    db.failOnce = 'INSERT INTO wa_opt_outs';
    await expect(byPhone()).rejects.toThrow('db down');
    expect(await unsubscribed()).toEqual([]);
    expect(await sequences()).toEqual(['active']);
  });
});

describe('removing by email', () => {
  it('takes every number known for it off WhatsApp, as a removal by the owner', async () => {
    await join('dana@example.test');
    await join('newer@example.test');
    await addOrder('052-000-0118', 'DANA@example.test');
    await addOrder('03-1234567', 'dana@example.test');
    await addSequence('+972530000958', 'Dana@example.test');
    await join('ron@example.test', OTHER);

    await byEmail('dana@example.test');

    expect(await optOuts()).toEqual(
      [PHONE, '+972520000118', '+972530000958'].map((phone) => ({ phone, reason: 'admin', raw_message: '' }))
    );
    expect(await sequences()).toEqual(['opted_out']);
    expect(await unsubscribed()).toEqual(['dana@example.test']);
  });

  it('works for an email nobody knows', async () => {
    await byEmail('lior@example.test');
    expect(await optOuts()).toEqual([]);
    expect(await unsubscribed()).toEqual(['lior@example.test']);
  });
});
