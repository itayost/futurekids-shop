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

export interface Person {
  // Unique in the list. Only the list itself uses it.
  key: string;
  // Finds the person's page. null for a number that has no email with it.
  id: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  // null for an address that was blocked without ever joining.
  joinedAt: string | null;
  cart: { total: number; at: string | null } | null;
  ordersCount: number;
  // Set for whoever gets no marketing. An email on its own has no reason on
  // record.
  removed: { at: string; reason: RemovalReason | null } | null;
}

export type PeopleFilter = 'all' | 'cart' | 'removed';

// Blocking writes both dates in one statement, so equal dates mean the person
// never joined.
const hasJoined = ({ created_at, unsubscribed_at }: MemberRow) =>
  unsubscribed_at === null || Date.parse(unsubscribed_at) > Date.parse(created_at);

function fromMember(member: MemberRow, optOuts: OptOutRow[]): Person {
  // What the person did says more than the email link that came with it.
  const optOut = optOuts.find(({ reason }) => reason !== 'email-unsubscribe') ?? optOuts[0];
  const { unsubscribed_at: removedAt, cart_total: total } = member;
  return {
    key: member.id,
    id: member.id,
    name: member.name || optOut?.name || '',
    email: member.email,
    phone: member.phone ?? optOut?.phone ?? null,
    joinedAt: hasJoined(member) ? member.created_at : null,
    cart: total !== null && !removedAt ? { total, at: member.cart_updated_at } : null,
    ordersCount: member.orders_count,
    removed: removedAt ? { at: removedAt, reason: optOut?.reason ?? null } : null,
  };
}

const fromOptOut = ({ phone, name, opted_out_at, reason }: OptOutRow): Person => ({
  key: phone,
  id: null,
  name,
  email: null,
  phone,
  joinedAt: null,
  cart: null,
  ordersCount: 0,
  removed: { at: opted_out_at, reason },
});

// Everyone the owner can look up, one line each: an email and a number that
// were removed together are one person. A number that left while its email
// stayed is a line of its own, since that person still gets email.
export function mergePeople(members: MemberRow[], optOuts: OptOutRow[]): Person[] {
  const removedEmails = new Set(members.filter((member) => member.unsubscribed_at).map((member) => member.email));
  const belongs = (optOut: OptOutRow) => optOut.emails.some((email) => removedEmails.has(email));
  const optOutsOf = (member: MemberRow) =>
    member.unsubscribed_at ? optOuts.filter(({ emails }) => emails.includes(member.email)) : [];

  return [
    ...members.map((member) => fromMember(member, optOutsOf(member))),
    ...optOuts.filter((optOut) => !belongs(optOut)).map(fromOptOut),
  ];
}

const removedTime = ({ removed }: Person) => (removed ? Date.parse(removed.at) : 0);

export function peopleInFilter(people: Person[], filter: PeopleFilter): Person[] {
  if (filter === 'all') return people.filter((person) => person.joinedAt !== null);
  if (filter === 'cart') return people.filter((person) => person.cart !== null);
  return people.filter((person) => person.removed !== null).sort((a, b) => removedTime(b) - removedTime(a));
}

export function countPeople(people: Person[]): Record<PeopleFilter, number> {
  const count = (filter: PeopleFilter) => peopleInFilter(people, filter).length;
  return { all: count('all'), cart: count('cart'), removed: count('removed') };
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
