'use client';

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import type { Person } from '@/lib/admin/people';
import { displayPhone, formatWhen, ordersCount } from '@/lib/admin/orders-text';
import { getsText, personName, reasonText } from '@/lib/admin/people-text';
import { personPath } from '@/lib/admin/path';
import { Ltr } from '../Facts';
import { SHEET } from '../styles';
import { CartTag } from './CartTag';

const ROW = 'flex min-h-[60px] items-center gap-3 px-3.5 py-3';
const SMALL = 'text-sm leading-normal text-quiet';

function Details({ person, now }: { person: Person; now: Date }) {
  const { email, phone, cart, ordersCount: orders, removed } = person;
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span className="max-w-full break-words font-bold leading-snug text-ink-strong">{personName(person)}</span>
        {email && <span className={SMALL}><Ltr>{email}</Ltr></span>}
        {phone && (removed || !email) && <span className={SMALL}><Ltr>{displayPhone(phone)}</Ltr></span>}
        {removed && <span className={SMALL}>{reasonText(removed)}</span>}
        {!removed && <span className={SMALL}>{[getsText(person), orders > 0 && ordersCount(orders)].filter(Boolean).join(', ')}</span>}
        <CartTag cart={cart} />
      </span>
      <span className={`${SMALL} shrink-0 whitespace-nowrap`}>{formatWhen(removed?.at ?? person.joinedAt, now, 'never')}</span>
    </>
  );
}

// Nothing is left to do for someone who was removed, so their row leads
// nowhere and says why.
export function PeopleRows({ people, now }: { people: Person[]; now: Date }) {
  return (
    <ul aria-label="חברי המועדון" className={`${SHEET} md:hidden`}>
      {people.map((person) => (
        <li key={person.key}>
          {person.id && !person.removed ? (
            <Link href={personPath(person.id)} className={`${ROW} hover:bg-yellow-100`}>
              <Details person={person} now={now} />
              <ChevronLeft aria-hidden className="h-5 w-5 shrink-0 text-quiet" />
            </Link>
          ) : (
            <div className={ROW}>
              <Details person={person} now={now} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
