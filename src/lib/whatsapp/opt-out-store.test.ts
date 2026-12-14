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
import { removeFromMarketing } from './opt-out-store';

const PHONE = '+972501234567';
const OTHER = '+972502222222';

describe('removeFromMarketing', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    db.failOnce = null;
    await db.current!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v);

  const addSequence = (phone: string, email: string, status = 'active') =>
    sql`INSERT INTO wa_cart_sequences (order_id, phone, email, items, restore_token, consent_text, status)
        VALUES ('o1', ${phone}, ${email}, '[]'::jsonb, ${phone + email + status}, 'c', ${status})`;
  const optOuts = () => sql`SELECT phone, reason, raw_message FROM wa_opt_outs ORDER BY phone`;
  const unsubscribed = async () =>
    (await sql`SELECT email FROM club_members WHERE unsubscribed_at IS NOT NULL ORDER BY email`).map((r) => r.email);
  const sequences = async () =>
    (await sql`SELECT status FROM wa_cart_sequences ORDER BY id`).map((r) => r.status);

  it('opts the number out, stops its active reminder and unsubscribes every email known for it', async () => {
    await saveSubscriber({ phone: PHONE, firstName: 'דנה', email: 'old@example.test' });
    await saveSubscriber({ phone: PHONE, firstName: 'דנה', email: 'new@example.test' });
    await addSequence(PHONE, 'cart@example.test', 'done');
    await addSequence(PHONE, 'cart@example.test');
    await saveSubscriber({ phone: OTHER, firstName: 'רון', email: 'ron@example.test' });
    await addSequence(OTHER, 'ron@example.test');

    await removeFromMarketing(PHONE);

    expect(await optOuts()).toEqual([{ phone: PHONE, reason: 'admin', raw_message: '' }]);
    expect(await unsubscribed()).toEqual(['cart@example.test', 'new@example.test', 'old@example.test']);
    expect(await sequences()).toEqual(['done', 'opted_out', 'active']);
  });

  it('works for a number that is on no list', async () => {
    await removeFromMarketing(PHONE);
    expect(await optOuts()).toEqual([{ phone: PHONE, reason: 'admin', raw_message: '' }]);
    expect(await unsubscribed()).toEqual([]);
  });

  it('keeps the first opt-out as it was, and still stops the reminder and the emails', async () => {
    await saveSubscriber({ phone: PHONE, firstName: 'דנה', email: 'dana@example.test' });
    await sql`INSERT INTO wa_opt_outs (phone, reason, raw_message) VALUES (${PHONE}, 'reply', 'הסר')`;
    await addSequence(PHONE, 'dana@example.test');
    await removeFromMarketing(PHONE);
    expect(await optOuts()).toEqual([{ phone: PHONE, reason: 'reply', raw_message: 'הסר' }]);
    expect(await unsubscribed()).toEqual(['dana@example.test']);
    expect(await sequences()).toEqual(['opted_out']);
  });

  it.each(['UPDATE wa_cart_sequences', 'SELECT DISTINCT LOWER(email)', 'INSERT INTO club_members'])(
    'records the opt-out first, reports a later failure (%s), and a second try finishes',
    async (failing) => {
      await saveSubscriber({ phone: PHONE, firstName: 'דנה', email: 'dana@example.test' });
      await addSequence(PHONE, 'dana@example.test');
      db.failOnce = failing;
      await expect(removeFromMarketing(PHONE)).rejects.toThrow('db down');
      expect(await optOuts()).toHaveLength(1);

      await removeFromMarketing(PHONE);
      expect(await optOuts()).toHaveLength(1);
      expect(await unsubscribed()).toEqual(['dana@example.test']);
      expect(await sequences()).toEqual(['opted_out']);
    },
  );

  it('changes nothing when the opt-out itself cannot be written', async () => {
    await saveSubscriber({ phone: PHONE, firstName: 'דנה', email: 'dana@example.test' });
    await addSequence(PHONE, 'dana@example.test');
    db.failOnce = 'INSERT INTO wa_opt_outs';
    await expect(removeFromMarketing(PHONE)).rejects.toThrow('db down');
    expect(await unsubscribed()).toEqual([]);
    expect(await sequences()).toEqual(['active']);
  });
});
