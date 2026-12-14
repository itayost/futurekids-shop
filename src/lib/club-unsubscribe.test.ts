import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  statements: [] as { text: string; values: unknown[] }[],
  failOn: null as string | null,
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    db.statements.push({ text, values });
    if (db.failOn && text.includes(db.failOn)) throw new Error('db failure');
    return [];
  },
}));

import { unsubscribeEmailFromClub } from './club-unsubscribe';

describe('unsubscribeEmailFromClub', () => {
  beforeEach(() => {
    db.statements = [];
    db.failOn = null;
  });

  it('suppresses the email, drops the cart, then opts out and stops WhatsApp, with the lowercased email', async () => {
    await unsubscribeEmailFromClub('  Dana@Example.TEST ');

    expect(db.statements).toHaveLength(4);
    expect(db.statements[0].text).toContain('INSERT INTO club_members');
    expect(db.statements[0].values).toEqual(['dana@example.test']);
    expect(db.statements[1].text).toContain('DELETE FROM member_carts');
    expect(db.statements[1].values).toEqual(['dana@example.test']);
    expect(db.statements[2].text).toContain('INSERT INTO wa_opt_outs');
    expect(db.statements[2].text).toContain("'email-unsubscribe'");
    expect(db.statements[2].text).toContain('ON CONFLICT (phone) DO NOTHING');
    expect(db.statements[2].text).toContain('FROM wa_cart_sequences');
    expect(db.statements[2].text).toContain('FROM wa_subscribers');
    expect(db.statements[2].values).toEqual(['dana@example.test', 'dana@example.test']);
    expect(db.statements[3].text).toContain('UPDATE wa_cart_sequences');
    expect(db.statements[3].text).toContain("status = 'opted_out'");
    expect(db.statements[3].text).toContain("status = 'active'");
    expect(db.statements[3].text).toContain('FROM wa_subscribers');
    expect(db.statements[3].values).toEqual(['dana@example.test', 'dana@example.test']);
  });

  it('rejects when the WhatsApp opt-out fails, after the email suppression already ran', async () => {
    db.failOn = 'wa_opt_outs';

    await expect(unsubscribeEmailFromClub('dana@example.test')).rejects.toThrow('db failure');

    expect(db.statements[0].text).toContain('INSERT INTO club_members');
    expect(db.statements[1].text).toContain('DELETE FROM member_carts');
  });
});
