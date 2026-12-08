import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ statements: [] as { text: string; values: unknown[] }[] }));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    db.statements.push({ text: strings.join('?'), values });
    return [];
  },
}));

import { unsubscribeEmailFromClub } from './club-unsubscribe';

describe('unsubscribeEmailFromClub', () => {
  beforeEach(() => {
    db.statements = [];
  });

  it('upserts the suppression, then deletes the saved cart, with the lowercased email', async () => {
    await unsubscribeEmailFromClub('  Dana@Example.TEST ');

    expect(db.statements).toHaveLength(2);
    expect(db.statements[0].text).toContain('INSERT INTO club_members');
    expect(db.statements[0].values).toEqual(['dana@example.test']);
    expect(db.statements[1].text).toContain('DELETE FROM member_carts');
    expect(db.statements[1].values).toEqual(['dana@example.test']);
  });
});
