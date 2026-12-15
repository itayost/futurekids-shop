import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  statements: [] as { text: string; values: unknown[] }[],
  rows: [] as Record<string, unknown>[],
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    db.statements.push({ text: strings.join('?'), values });
    return db.rows;
  },
}));

import { postgresCartSequenceRepository as repository } from './repository';

const PHONE = '+972501234567';

beforeEach(() => {
  db.statements = [];
  db.rows = [];
});

describe('postgresCartSequenceRepository.cancelActiveForContact', () => {
  const NOTE = 'consent withdrawn at checkout';

  it('cancels only the active series with that phone and email, and returns how many', async () => {
    db.rows = [{ id: '7' }];
    expect(await repository.cancelActiveForContact(PHONE, ' Dana@Example.TEST ', NOTE)).toBe(1);
    expect(db.statements).toHaveLength(1);
    const [statement] = db.statements;
    expect(statement.text).toContain('UPDATE wa_cart_sequences');
    expect(statement.text).toContain("SET status = 'cancelled'");
    expect(statement.text).toContain('WHERE phone = ? AND LOWER(email) = ? AND status = \'active\'');
    expect(statement.values).toEqual([NOTE, PHONE, 'dana@example.test']);
  });

  it('returns 0 when that phone and email have no active series', async () => {
    expect(await repository.cancelActiveForContact(PHONE, 'dana@example.test', NOTE)).toBe(0);
  });

  it('returns 0 for an empty email without asking the database', async () => {
    expect(await repository.cancelActiveForContact(PHONE, '  ', NOTE)).toBe(0);
    expect(db.statements).toHaveLength(0);
  });
});

describe('postgresCartSequenceRepository.hasPaidOrderSince', () => {
  const since = new Date('2026-12-08T10:00:00Z');
  const keys = ['972501234567', '0501234567'];

  it('counts an order created or paid since the series started', async () => {
    db.rows = [{ paid: true }];
    expect(await repository.hasPaidOrderSince('dana@example.test', keys, since)).toBe(true);
    const [statement] = db.statements;
    expect(statement.text).toContain('created_at >= ?::timestamptz OR paid_at >= ?::timestamptz');
    expect(statement.text).toContain('paid_at >=');
    expect(statement.values).toEqual([since, since, 'dana@example.test', keys]);
  });

  it('keeps the paid statuses and the digits-only phone match', async () => {
    db.rows = [{ paid: false }];
    expect(await repository.hasPaidOrderSince('dana@example.test', keys, since)).toBe(false);
    const [statement] = db.statements;
    expect(statement.text).toContain("status IN ('PAID', 'SHIPPED', 'DELIVERED')");
    expect(statement.text).toContain("regexp_replace(phone, '[^0-9]', '', 'g') = ANY(?::text[])");
  });
});

describe('postgresCartSequenceRepository.isEmailUnsubscribedSince', () => {
  const CHECKOUT = new Date('2026-12-15T10:00:00Z');

  it('finds an unsubscribe made at or after the checkout, by the trimmed, lower-cased address', async () => {
    db.rows = [{ found: 1 }];
    expect(await repository.isEmailUnsubscribedSince('  Dana@Example.TEST ', CHECKOUT)).toBe(true);
    const [statement] = db.statements;
    expect(statement.text).toContain('FROM club_members');
    expect(statement.text).toContain('unsubscribed_at >= ?::timestamptz');
    expect(statement.values).toEqual(['dana@example.test', CHECKOUT]);
  });

  it('answers false when the email is not unsubscribed', async () => {
    expect(await repository.isEmailUnsubscribedSince('dana@example.test', CHECKOUT)).toBe(false);
  });

  it('answers false for an empty email without asking the database', async () => {
    expect(await repository.isEmailUnsubscribedSince('', CHECKOUT)).toBe(false);
    expect(await repository.isEmailUnsubscribedSince('   ', CHECKOUT)).toBe(false);
    expect(db.statements).toHaveLength(0);
  });
});
