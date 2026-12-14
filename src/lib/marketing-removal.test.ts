import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  statements: [] as { text: string; values: unknown[] }[],
  // Phones on the orders of an email, and emails known for a phone.
  phones: [] as string[],
  emails: [] as string[],
  failOn: null as string | null,
}));
const unsubscribeEmailFromClub = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    db.statements.push({ text, values });
    if (db.failOn && text.includes(db.failOn)) throw new Error('db failure');
    if (text.includes('SELECT phone FROM orders')) return db.phones.map((phone) => ({ phone }));
    if (text.includes('FROM orders')) return db.emails.map((email) => ({ email }));
    return [];
  },
}));
vi.mock('@/lib/club-unsubscribe', () => ({ unsubscribeEmailFromClub }));

import { removeFromMarketing } from './marketing-removal';

const optOuts = () => db.statements.find(({ text }) => text.includes('INSERT INTO wa_opt_outs'));
const stopped = () => db.statements.find(({ text }) => text.includes('UPDATE wa_cart_sequences'));

beforeEach(() => {
  Object.assign(db, { statements: [], phones: [], emails: [], failOn: null });
  unsubscribeEmailFromClub.mockClear();
});

describe('removing by email', () => {
  it('takes the numbers of its orders off WhatsApp, then the email off the club', async () => {
    db.phones = ['050-000-0034', '+972500000034', '03-1234567', '0520000118'];
    unsubscribeEmailFromClub.mockImplementationOnce(async () => {
      // An opt-out that exists is not overwritten, so the owner's comes first.
      expect(optOuts()).toBeTruthy();
    });
    await removeFromMarketing({ kind: 'email', value: 'dana@example.com' });

    expect(optOuts()?.text).toContain("'admin'");
    expect(optOuts()?.text).toContain('ON CONFLICT (phone) DO NOTHING');
    expect(optOuts()?.values).toEqual([['+972500000034', '+972520000118']]);
    expect(stopped()?.values).toEqual([['+972500000034', '+972520000118']]);
    expect(unsubscribeEmailFromClub).toHaveBeenCalledExactlyOnceWith('dana@example.com');
  });

  it('works for an email that never ordered', async () => {
    await removeFromMarketing({ kind: 'email', value: 'lior@example.com' });
    expect(optOuts()).toBeUndefined();
    expect(unsubscribeEmailFromClub).toHaveBeenCalledExactlyOnceWith('lior@example.com');
  });
});

describe('removing by number', () => {
  it('takes the number off WhatsApp and every email known for it off the club', async () => {
    db.emails = ['dana@example.com', 'work@example.com'];
    await removeFromMarketing({ kind: 'phone', value: '+972500000034' });

    expect(optOuts()?.values).toEqual([['+972500000034']]);
    expect(unsubscribeEmailFromClub.mock.calls).toEqual([['dana@example.com'], ['work@example.com']]);
  });

  it('works for a number nobody knows', async () => {
    await removeFromMarketing({ kind: 'phone', value: '+972500000655' });
    expect(optOuts()?.values).toEqual([['+972500000655']]);
    expect(unsubscribeEmailFromClub).not.toHaveBeenCalled();
  });
});

it('reports a step that failed, so that the owner tries again', async () => {
  db.failOn = 'INSERT INTO wa_opt_outs';
  await expect(removeFromMarketing({ kind: 'phone', value: '+972500000655' })).rejects.toThrow('db failure');
});
