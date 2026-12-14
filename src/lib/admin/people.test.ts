import { describe, expect, it } from 'vitest';
import {
  countPeople,
  mergePeople,
  peopleInFilter,
  readAddress,
  searchPeople,
  type MemberRow,
  type OptOutRow,
} from './people';

const member = (email: string, over: Partial<MemberRow> = {}): MemberRow => ({
  id: `id-${email.split('@')[0]}`,
  email,
  name: '',
  phone: null,
  created_at: '2026-12-01T10:00:00.000Z',
  unsubscribed_at: null,
  cart_total: null,
  cart_updated_at: null,
  orders_count: 0,
  ...over,
});
const optOut = (phone: string, over: Partial<OptOutRow> = {}): OptOutRow => ({
  phone,
  reason: 'reply',
  opted_out_at: '2026-12-12T10:00:00.000Z',
  name: '',
  emails: [],
  ...over,
});

const DANA = member('dana@example.com', { name: 'דנה כהן', phone: '050-000-0034' });

describe('mergePeople', () => {
  it('keeps an active member as they are', () => {
    expect(mergePeople([DANA], [])).toEqual([
      {
        key: 'id-dana',
        id: 'id-dana',
        name: 'דנה כהן',
        email: 'dana@example.com',
        phone: '050-000-0034',
        joinedAt: '2026-12-01T10:00:00.000Z',
        cart: null,
        ordersCount: 0,
        removed: null,
      },
    ]);
  });

  it('makes one line of an email and a number that were removed together', () => {
    const removed = { ...DANA, unsubscribed_at: '2026-12-12T10:00:01.000Z' };
    const [person, ...others] = mergePeople([removed], [optOut('+972500000034', { emails: ['dana@example.com'] })]);
    expect(others).toEqual([]);
    expect(person.removed).toEqual({ at: '2026-12-12T10:00:01.000Z', reason: 'reply' });
    expect(person.phone).toBe('050-000-0034');
  });

  it('shows the number an email was removed with when no order has one', () => {
    const removed = member('roi@example.com', { unsubscribed_at: '2026-12-12T10:00:01.000Z' });
    const [person] = mergePeople([removed], [optOut('+972500000655', { emails: ['roi@example.com'], name: 'רועי' })]);
    expect(person).toMatchObject({ phone: '+972500000655', name: 'רועי' });
  });

  it('lists a number that left on its own', () => {
    const [person] = mergePeople([], [optOut('+972530000958', { reason: 'button', name: 'עידן' })]);
    expect(person).toMatchObject({
      key: '+972530000958',
      id: null,
      email: null,
      phone: '+972530000958',
      name: 'עידן',
      joinedAt: null,
      removed: { at: '2026-12-12T10:00:00.000Z', reason: 'button' },
    });
  });

  it('does not call a member removed when only their number left', () => {
    const people = mergePeople([DANA], [optOut('+972500000034', { emails: ['dana@example.com'] })]);
    expect(people.map((person) => [person.email, Boolean(person.removed)])).toEqual([
      ['dana@example.com', false],
      [null, true],
    ]);
  });

  it('lists a number once when it belongs to two removed emails', () => {
    const gone = { unsubscribed_at: '2026-12-12T10:00:01.000Z' };
    const people = mergePeople(
      [member('a@example.com', gone), member('b@example.com', gone)],
      [optOut('+972500000034', { emails: ['a@example.com', 'b@example.com'] })]
    );
    expect(people.map((person) => person.email)).toEqual(['a@example.com', 'b@example.com']);
  });

  it('has no reason for an email that was removed on its own', () => {
    const [person] = mergePeople([member('tamar@example.com', { unsubscribed_at: '2026-12-06T10:00:00.000Z' })], []);
    expect(person.removed).toEqual({ at: '2026-12-06T10:00:00.000Z', reason: null });
  });

  it('tells someone who was blocked in advance from someone who joined', () => {
    const at = '2026-12-06T10:00:00.000Z';
    const [person] = mergePeople([member('lior@example.com', { created_at: at, unsubscribed_at: at })], []);
    expect(person.joinedAt).toBeNull();
  });

  it('drops the saved cart of a person who was removed', () => {
    const cart = { cart_total: 129, cart_updated_at: '2026-12-02T10:00:00.000Z' };
    expect(mergePeople([member('a@example.com', cart)], [])[0].cart).toEqual({ total: 129, at: '2026-12-02T10:00:00.000Z' });
    expect(mergePeople([member('a@example.com', { ...cart, unsubscribed_at: '2026-12-03T10:00:00.000Z' })], [])[0].cart).toBeNull();
  });
});

const PEOPLE = mergePeople(
  [
    DANA,
    member('yoav@example.com', { name: 'יואב לוי', cart_total: 129, cart_updated_at: '2026-12-02T10:00:00.000Z' }),
    member('tamar@example.com', { name: 'תמר', unsubscribed_at: '2026-12-06T10:00:00.000Z' }),
    member('lior@example.com', { created_at: '2026-12-13T10:00:00.000Z', unsubscribed_at: '2026-12-13T10:00:00.000Z' }),
  ],
  [optOut('+972530000958', { name: 'עידן' })]
);
const emails = (people: typeof PEOPLE) => people.map(({ email, phone }) => email ?? phone);

describe('the filters', () => {
  it('counts whoever joined, open carts and everyone who was removed', () => {
    expect(countPeople(PEOPLE)).toEqual({ all: 3, cart: 1, removed: 3 });
  });

  it('puts the latest removal first', () => {
    expect(emails(peopleInFilter(PEOPLE, 'removed'))).toEqual(['lior@example.com', '+972530000958', 'tamar@example.com']);
    expect(emails(peopleInFilter(PEOPLE, 'cart'))).toEqual(['yoav@example.com']);
    expect(emails(peopleInFilter(PEOPLE, 'all'))).toEqual(['dana@example.com', 'yoav@example.com', 'tamar@example.com']);
  });
});

describe('searchPeople', () => {
  it('finds by name, email and any way of writing a number', () => {
    expect(emails(searchPeople(PEOPLE, 'דנה'))).toEqual(['dana@example.com']);
    expect(emails(searchPeople(PEOPLE, 'YOAV@'))).toEqual(['yoav@example.com']);
    expect(emails(searchPeople(PEOPLE, '0500000034'))).toEqual(['dana@example.com']);
    expect(emails(searchPeople(PEOPLE, '+972 50-000-0034'))).toEqual(['dana@example.com']);
  });

  it('finds people who were removed, with or without an email', () => {
    expect(emails(searchPeople(PEOPLE, '053-000'))).toEqual(['+972530000958']);
    expect(emails(searchPeople(PEOPLE, 'lior@example.com'))).toEqual(['lior@example.com']);
  });

  it('finds nobody for an empty search', () => {
    expect(searchPeople(PEOPLE, '  ')).toEqual([]);
  });
});

describe('readAddress', () => {
  it('reads an email and a mobile number', () => {
    expect(readAddress(' Lior@Example.com ')).toEqual({ kind: 'email', value: 'lior@example.com' });
    expect(readAddress('050-000-0655')).toEqual({ kind: 'phone', value: '+972500000655' });
  });

  it('takes nothing else for an address', () => {
    for (const text of ['', 'ליאור', 'lior@', 'a b@example.com', '03-1234567', '050', `${'a'.repeat(250)}@example.com`]) {
      expect(readAddress(text)).toBeNull();
    }
  });
});
