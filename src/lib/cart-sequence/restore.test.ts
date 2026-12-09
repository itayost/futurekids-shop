import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  statements: [] as { text: string; values: unknown[] }[],
  row: null as { items: unknown; created_at: string } | null,
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    db.statements.push({ text: strings.join('?'), values });
    return db.row ? [db.row] : [];
  },
}));

import { RESTORE_TTL_MS } from './steps';
import { restoreItemsForToken } from './restore';

const NOW = new Date('2026-12-08T12:00:00.000Z');
const RECENT = new Date(NOW.getTime() - 60 * 60 * 1000).toISOString();
const TOKEN = 'abcdefghijklmnopqrstuv';

beforeEach(() => {
  db.statements = [];
  db.row = null;
});

describe('restoreItemsForToken', () => {
  it('rebuilds the cart from the catalogue, dropping delisted products', async () => {
    db.row = {
      items: [
        { productId: 'ai-book', quantity: 2 },
        { productId: 'gone', quantity: 1 },
      ],
      created_at: RECENT,
    };
    expect(await restoreItemsForToken(TOKEN, NOW)).toEqual([
      {
        productId: 'ai-book',
        slug: 'ai',
        name: 'בינה מלאכותית לילדים',
        price: 75,
        quantity: 2,
        image: '/AI.png',
      },
    ]);
    expect(db.statements).toHaveLength(1);
    expect(db.statements[0].values).toEqual([TOKEN]);
  });

  it('is null for an unknown token', async () => {
    expect(await restoreItemsForToken(TOKEN, NOW)).toBeNull();
  });

  it('is valid exactly at the TTL and null once older', async () => {
    const items = [{ productId: 'ai-book', quantity: 1 }];
    db.row = { items, created_at: new Date(NOW.getTime() - RESTORE_TTL_MS).toISOString() };
    expect(await restoreItemsForToken(TOKEN, NOW)).toHaveLength(1);
    db.row = { items, created_at: new Date(NOW.getTime() - RESTORE_TTL_MS - 1).toISOString() };
    expect(await restoreItemsForToken(TOKEN, NOW)).toBeNull();
  });

  it('is null and runs no SQL for a malformed token', async () => {
    db.row = { items: [{ productId: 'ai-book', quantity: 1 }], created_at: RECENT };
    for (const bad of ['', 'short', 'has space in it xxxxxxxx', 'a'.repeat(65), "x';DROP TABLE a;--xxxxxxxx"]) {
      expect(await restoreItemsForToken(bad, NOW)).toBeNull();
    }
    expect(db.statements).toHaveLength(0);
  });

  it('drops entries with a bad quantity or a non-string productId', async () => {
    db.row = {
      items: [
        { productId: 'ai-book', quantity: 0 },
        { productId: 'ai-book', quantity: -1 },
        { productId: 'ai-book', quantity: 1.5 },
        { productId: 'ai-book', quantity: '2' },
        { productId: 42, quantity: 1 },
        { productId: 'algorithms-book', quantity: 3 },
      ],
      created_at: RECENT,
    };
    expect(await restoreItemsForToken(TOKEN, NOW)).toEqual([
      expect.objectContaining({ productId: 'algorithms-book', quantity: 3 }),
    ]);
  });

  it('gives an empty cart when items is not an array', async () => {
    db.row = { items: { productId: 'ai-book' }, created_at: RECENT };
    expect(await restoreItemsForToken(TOKEN, NOW)).toEqual([]);
  });
});
