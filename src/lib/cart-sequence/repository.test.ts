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

describe('postgresCartSequenceRepository.cancelActiveForPhone', () => {
  it('cancels only the active series of that phone, with the note, and returns how many', async () => {
    db.rows = [{ id: '7' }];
    expect(await repository.cancelActiveForPhone(PHONE, 'consent withdrawn at checkout')).toBe(1);
    expect(db.statements).toHaveLength(1);
    const [statement] = db.statements;
    expect(statement.text).toContain('UPDATE wa_cart_sequences');
    expect(statement.text).toContain("SET status = 'cancelled'");
    expect(statement.text).toContain("status = 'active'");
    expect(statement.values).toEqual(['consent withdrawn at checkout', PHONE]);
  });

  it('returns 0 when the phone has no active series', async () => {
    expect(await repository.cancelActiveForPhone(PHONE, 'consent withdrawn at checkout')).toBe(0);
  });
});
