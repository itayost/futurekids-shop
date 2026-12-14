'use client';

import Link from 'next/link';
import type { Person } from '@/lib/admin/people';
import { displayPhone, formatWhen } from '@/lib/admin/orders-text';
import { getsText, personName, removedText, whoText } from '@/lib/admin/people-text';
import { personPath, removePath } from '@/lib/admin/path';
import { Ltr } from '../Facts';
import { CartTag } from './CartTag';

const CELL = 'px-4 py-2 text-start align-middle';
const none = (text: string) => <span className="text-sm text-quiet">{text}</span>;

function Row({ person, now }: { person: Person; now: Date }) {
  const { id, email, phone, removed, cart, ordersCount, joinedAt } = person;
  const page = id && !removed ? id : null;
  return (
    <tr className="hover:bg-yellow-50">
      <th scope="row" className={`${CELL} font-bold text-ink-strong`}>
        {page ? (
          <Link href={personPath(page)} className="inline-flex min-h-11 items-center underline underline-offset-4">
            {personName(person)}
          </Link>
        ) : (
          <span className="inline-flex min-h-11 items-center">{personName(person)}</span>
        )}
      </th>
      <td className={CELL}>{email ? <Ltr>{email}</Ltr> : none('אין')}</td>
      <td className={`${CELL} whitespace-nowrap`}>{phone ? <Ltr>{displayPhone(phone)}</Ltr> : none('אין')}</td>
      <td className={`${CELL} whitespace-nowrap`}>{removed ? none('כלום') : getsText(person)}</td>
      <td className={CELL}>
        <span className="flex flex-col items-start">
          {ordersCount || none('עוד לא')}
          <CartTag cart={cart} />
        </span>
      </td>
      <td className={`${CELL} whitespace-nowrap`}>{formatWhen(joinedAt, now, 'never') || none('לא הצטרפו')}</td>
      <td className={CELL}>
        {page && (
          <Link
            href={removePath(page)}
            aria-label={`להסיר את ${whoText(person)} מהדיוור`}
            className="inline-flex min-h-11 items-center text-[15px] font-bold text-brick underline underline-offset-4"
          >
            להסיר
          </Link>
        )}
        {removed && none(removedText(removed, now))}
      </td>
    </tr>
  );
}

export function PeopleTable({ people, now }: { people: Person[]; now: Date }) {
  return (
    <div className="hidden overflow-hidden rounded-[14px] border-2 border-ink bg-white md:block">
      <table className="w-full border-collapse">
        <thead className="border-b-2 border-ink bg-field-fill text-sm font-bold text-ink">
          <tr>
            <th scope="col" className={`${CELL} py-3`}>שם</th>
            <th scope="col" className={CELL}>מייל</th>
            <th scope="col" className={`${CELL} w-[13%]`}>נייד</th>
            <th scope="col" className={`${CELL} w-[13%]`}>מקבלים</th>
            <th scope="col" className={`${CELL} w-[13%]`}>הזמנות</th>
            <th scope="col" className={`${CELL} w-[10%]`}>הצטרפות</th>
            <th scope="col" className={`${CELL} w-[16%]`}>דיוור</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {people.map((person) => (
            <Row key={person.key} person={person} now={now} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
