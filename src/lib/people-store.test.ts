import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import { countPeople } from './admin/people';
import { removeFromMarketing } from './marketing-removal';
import { loadPeople } from './people-store';
import { countSubscribers, saveSubscriber } from './wa-marketing/subscribers';

const DANA = { phone: '+972500000034', firstName: 'דנה', email: 'dana@example.test' };

describe('loadPeople, against a database', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v);
  const join = (email: string) => sql`INSERT INTO club_members (email) VALUES (${email})`;

  it('counts for WhatsApp exactly the people a message would reach', async () => {
    await join(DANA.email);
    await join('yoav@example.test');
    await saveSubscriber(DANA);
    await saveSubscriber({ phone: '+972500000088', firstName: 'עומר', email: DANA.email });
    await saveSubscriber({ phone: '+972500000077', firstName: '', email: 'left@example.test' });
    await sql`INSERT INTO wa_opt_outs (phone, reason) VALUES (${'+972500000077'}, ${'reply'})`;

    const people = await loadPeople();
    expect(countPeople(people)).toEqual({ all: 3, whatsapp: 2, cart: 0, removed: 1 });
    expect(countPeople(people).whatsapp).toBe(await countSubscribers());
  });

  it('opens a number without an email by an id that does not hold it', async () => {
    await saveSubscriber(DANA);
    const [person] = await loadPeople();
    expect(person).toMatchObject({ name: 'דנה', email: null, phone: DANA.phone, whatsapp: true });
    expect(person.id).toMatch(/^wa-\d{20}$/);
    expect(person.id).not.toContain('500000034');
    expect((await loadPeople())[0].id).toBe(person.id);
  });

  it('keeps an email and its number one person after they were removed', async () => {
    await join(DANA.email);
    await saveSubscriber(DANA);
    await removeFromMarketing({ kind: 'email', value: DANA.email });
    const people = await loadPeople();
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ email: DANA.email, phone: DANA.phone, name: 'דנה', whatsapp: false, removed: { reason: 'admin' } });
  });
});
