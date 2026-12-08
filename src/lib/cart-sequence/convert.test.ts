import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  statements: [] as { text: string; values: unknown[] }[],
  order: null as { email: string | null; phone: string | null } | null,
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    db.statements.push({ text, values });
    if (text.includes('FROM orders')) return db.order ? [db.order] : [];
    if (text.includes('UPDATE wa_cart_sequences')) return [{ id: 1 }, { id: 2 }];
    return [];
  },
}));

import { convertCartSequencesForOrder, stopCartSequencesForOrder } from './convert';

const updates = () => db.statements.filter((s) => s.text.includes('UPDATE wa_cart_sequences'));

beforeEach(() => {
  db.statements = [];
  db.order = { email: 'Dana@Example.test', phone: '050-123-4567' };
});

describe('convertCartSequencesForOrder', () => {
  it('binds the order id, the lowercased email and the E.164 phone', async () => {
    const count = await convertCartSequencesForOrder('order-1');
    expect(count).toBe(2);
    expect(updates()).toHaveLength(1);
    const values = updates()[0].values;
    expect(values).toContain('order-1');
    expect(values).toContain('dana@example.test');
    expect(values).toContain('+972501234567');
    expect(updates()[0].text).toContain("status = 'converted'");
  });

  it('converts nothing and does not throw when the order is missing', async () => {
    db.order = null;
    await expect(convertCartSequencesForOrder('order-1')).resolves.toBe(0);
    expect(updates()).toHaveLength(0);
  });

  it('binds a null phone when the order phone is not an Israeli mobile', async () => {
    db.order = { email: null, phone: '03-123-4567' };
    await convertCartSequencesForOrder('order-1');
    const values = updates()[0].values;
    expect(values).toContain('');
    expect(values).toContain(null);
  });
});

describe('stopCartSequencesForOrder', () => {
  it('cancels active sequences bound to the order id', async () => {
    const count = await stopCartSequencesForOrder('order-1');
    expect(count).toBe(2);
    expect(updates()[0].values).toEqual(['order-1']);
    expect(updates()[0].text).toContain("status = 'cancelled'");
  });
});
