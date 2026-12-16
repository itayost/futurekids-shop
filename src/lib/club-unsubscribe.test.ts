import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  statements: [] as { text: string; values: unknown[] }[],
  failOn: null as string | null,
}));

// Like the Neon driver: a fragment is put inside the statement that holds it, and
// only a statement that is awaited runs.
vi.mock('@/lib/db', () => {
  class Statement {
    constructor(
      readonly text: string,
      readonly values: unknown[],
    ) {}
    then(ok: (rows: unknown[]) => void, fail: (error: Error) => void) {
      db.statements.push({ text: this.text, values: this.values });
      if (db.failOn && this.text.includes(db.failOn)) fail(new Error('db failure'));
      else ok([]);
    }
  }
  return {
    sql: (strings: TemplateStringsArray, ...values: unknown[]) =>
      new Statement(
        strings.reduce((text, part, i) => {
          const value = values[i - 1];
          return text + (value instanceof Statement ? value.text : '?') + part;
        }),
        values.flatMap((value) => (value instanceof Statement ? value.values : [value])),
      ),
  };
});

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
    expect(db.statements[2].text).toContain('FROM wa_subscriber_emails');
    expect(db.statements[2].values).toEqual(['dana@example.test', 'dana@example.test']);
    expect(db.statements[3].text).toContain('UPDATE wa_cart_sequences');
    expect(db.statements[3].text).toContain("status = 'opted_out'");
    expect(db.statements[3].text).toContain("status = 'active'");
    expect(db.statements[3].text).toContain('FROM wa_subscriber_emails');
    expect(db.statements[3].values).toEqual(['dana@example.test', 'dana@example.test']);
  });

  it('rejects when the WhatsApp opt-out fails, after the email suppression already ran', async () => {
    db.failOn = 'wa_opt_outs';

    await expect(unsubscribeEmailFromClub('dana@example.test')).rejects.toThrow('db failure');

    expect(db.statements[0].text).toContain('INSERT INTO club_members');
    expect(db.statements[1].text).toContain('DELETE FROM member_carts');
  });
});
