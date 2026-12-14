import { normalizeIsraeliMobile } from '@/lib/whatsapp/phone';
import { localDigits } from './orders';

// A row of club_members, with what the orders of that email add to it.
export interface MemberRow {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  created_at: string;
  unsubscribed_at: string | null;
  cart_total: number | null;
  cart_updated_at: string | null;
  orders_count: number;
}

// How a number came to be off the list, as wa_opt_outs records it.
export type RemovalReason = 'reply' | 'button' | 'email-unsubscribe' | 'admin' | 'whatsapp-settings';

// A row of wa_opt_outs, with the emails that are known for the number.
export interface OptOutRow {
  phone: string;
  reason: RemovalReason;
  opted_out_at: string;
  name: string;
  emails: string[];
}

// A number that gets the WhatsApp messages: on the list, and did not leave.
export interface SubscriberRow {
  id: string;
  phone: string;
  // What was given with the number the last time it joined.
  email: string;
  name: string;
  created_at: string;
}

export interface Person {
  // Unique in the list. Only the list itself uses it.
  key: string;
  // Finds the person's page. null for a number that left on its own.
  id: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  // null for an address that was blocked without ever joining.
  joinedAt: string | null;
  cart: { total: number; at: string | null } | null;
  ordersCount: number;
  whatsapp: boolean;
  // Set for whoever gets no marketing. An email on its own has no reason on
  // record.
  removed: { at: string; reason: RemovalReason | null } | null;
}

export type PeopleFilter = 'all' | 'whatsapp' | 'cart' | 'removed';

// Blocking writes both dates in one statement, so equal dates mean the person
// never joined.
const hasJoined = ({ created_at, unsubscribed_at }: MemberRow) =>
  unsubscribed_at === null || Date.parse(unsubscribed_at) > Date.parse(created_at);

function fromMember(member: MemberRow, optOuts: OptOutRow[], subscriber: SubscriberRow | undefined): Person {
  // What the person did says more than the email link that came with it.
  const optOut = optOuts.find(({ reason }) => reason !== 'email-unsubscribe') ?? optOuts[0];
  const { unsubscribed_at: removedAt, cart_total: total } = member;
  return {
    key: member.id,
    id: member.id,
    name: member.name || subscriber?.name || optOut?.name || '',
    email: member.email,
    phone: subscriber?.phone ?? member.phone ?? optOut?.phone ?? null,
    joinedAt: hasJoined(member) ? member.created_at : null,
    cart: total !== null && !removedAt ? { total, at: member.cart_updated_at } : null,
    ordersCount: member.orders_count,
    whatsapp: subscriber !== undefined,
    removed: removedAt ? { at: removedAt, reason: optOut?.reason ?? null } : null,
  };
}

const fromSubscriber = ({ id, name, phone, created_at }: SubscriberRow): Person => ({
  key: id,
  id,
  name,
  email: null,
  phone,
  joinedAt: created_at,
  cart: null,
  ordersCount: 0,
  whatsapp: true,
  removed: null,
});

const fromOptOut = ({ phone, name, opted_out_at, reason }: OptOutRow): Person => ({
  key: phone,
  id: null,
  name,
  email: null,
  phone,
  joinedAt: null,
  cart: null,
  ordersCount: 0,
  whatsapp: false,
  removed: { at: opted_out_at, reason },
});

// Everyone the owner can look up, one line each: an email and a number that
// were removed together are one person. A number that left while its email
// stayed is a line of its own, since that person still gets email. So is every
// number on the WhatsApp list beyond the first one of an email: each of them
// gets the message.
export function mergePeople(members: MemberRow[], optOuts: OptOutRow[], subscribers: SubscriberRow[]): Person[] {
  const removedEmails = new Set(members.filter((member) => member.unsubscribed_at).map((member) => member.email));
  const belongs = (optOut: OptOutRow) => optOut.emails.some((email) => removedEmails.has(email));
  const optOutsOf = (member: MemberRow) =>
    member.unsubscribed_at ? optOuts.filter(({ emails }) => emails.includes(member.email)) : [];

  const active = new Set(members.filter((member) => !member.unsubscribed_at).map((member) => member.email));
  const numberOf = new Map<string, SubscriberRow>();
  for (const subscriber of subscribers) {
    if (active.has(subscriber.email) && !numberOf.has(subscriber.email)) numberOf.set(subscriber.email, subscriber);
  }

  return [
    ...members.map((member) => fromMember(member, optOutsOf(member), numberOf.get(member.email))),
    ...subscribers.filter((subscriber) => numberOf.get(subscriber.email) !== subscriber).map(fromSubscriber),
    ...optOuts.filter((optOut) => !belongs(optOut)).map(fromOptOut),
  ];
}

const removedTime = ({ removed }: Person) => (removed ? Date.parse(removed.at) : 0);
const joinedTime = ({ joinedAt }: Person) => (joinedAt ? Date.parse(joinedAt) : 0);
const byTime = (time: (person: Person) => number) => (a: Person, b: Person) => time(b) - time(a);

export function peopleInFilter(people: Person[], filter: PeopleFilter): Person[] {
  if (filter === 'removed') return people.filter((person) => person.removed !== null).sort(byTime(removedTime));
  const isIn = {
    all: (person: Person) => person.joinedAt !== null,
    whatsapp: (person: Person) => person.whatsapp,
    cart: (person: Person) => person.cart !== null,
  }[filter];
  return people.filter(isIn).sort(byTime(joinedTime));
}

export function countPeople(people: Person[]): Record<PeopleFilter, number> {
  const count = (filter: PeopleFilter) => peopleInFilter(people, filter).length;
  return { all: count('all'), whatsapp: count('whatsapp'), cart: count('cart'), removed: count('removed') };
}

const LOOKS_LIKE_PHONE = /^[\d\s+().-]+$/;
const MIN_PHONE_DIGITS = 3;

// Searches everyone, whatever filter is open.
export function searchPeople(people: Person[], query: string): Person[] {
  const text = query.trim().toLowerCase();
  if (!text) return [];

  const digits = LOOKS_LIKE_PHONE.test(text) ? localDigits(text) : '';
  return people.filter(({ name, email, phone }) => {
    if (digits.length >= MIN_PHONE_DIGITS && phone && localDigits(phone).includes(digits)) return true;
    return name.toLowerCase().includes(text) || Boolean(email?.includes(text));
  });
}

// An email in lower case, or a mobile number in E.164.
export interface Address {
  kind: 'email' | 'phone';
  value: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

// null for anything that is not one whole address.
export function readAddress(text: string): Address | null {
  const trimmed = text.trim();
  if (EMAIL.test(trimmed) && trimmed.length <= MAX_EMAIL_LENGTH) return { kind: 'email', value: trimmed.toLowerCase() };
  const mobile = normalizeIsraeliMobile(trimmed);
  return mobile.ok ? { kind: 'phone', value: mobile.e164 } : null;
}
