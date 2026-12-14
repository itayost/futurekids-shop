'use client';

import Link from 'next/link';
import { UserMinus } from 'lucide-react';
import { localDigits } from '@/lib/admin/orders';
import { displayPhone } from '@/lib/admin/orders-text';
import { readAddress, searchPeople, type Address, type Person } from '@/lib/admin/people';
import { peopleCount } from '@/lib/admin/people-text';
import { BLOCK_PATH } from '@/lib/admin/path';
import { Ltr } from '../Facts';
import { CARD, SECOND, TEXT } from '../styles';
import { PeopleResults } from './PeopleResults';

const isTheirs = ({ kind, value }: Address, { email, phone }: Person) =>
  kind === 'email' ? email === value : phone !== null && localDigits(phone) === localDigits(value);

// Someone may ask to stop the messages without ever having joined.
function BlockCard({ address: { kind, value } }: { address: Address }) {
  return (
    <section className={`${CARD} flex flex-col items-start gap-3 p-[18px] md:max-w-2xl`}>
      <h2 className="text-xl font-black leading-tight text-ink-strong">
        <Ltr>{kind === 'email' ? value : displayPhone(value)}</Ltr> לא במועדון
      </h2>
      <p className="leading-normal">ביקשו ממך להפסיק לשלוח הודעות? אפשר לחסום מייל או נייד מראש, גם בלי שהצטרפו.</p>
      <Link href={BLOCK_PATH} className={`${SECOND} w-full md:w-auto`}>
        <UserMinus aria-hidden className="h-5 w-5" />
        {kind === 'email' ? 'לחסום את הכתובת' : 'לחסום את המספר'}
      </Link>
    </section>
  );
}

interface Props {
  people: Person[];
  query: string;
  now: Date;
  onClear: () => void;
}

export function Found({ people, query, now, onClear }: Props) {
  const found = searchPeople(people, query);
  const address = readAddress(query);
  const canBlock = address !== null && !people.some((person) => isTheirs(address, person));

  return (
    <div className="flex flex-col gap-3.5">
      <p role="status" className="font-bold text-ink-strong">
        {found.length === 0 ? 'לא מצאנו' : `${found.length === 1 ? 'נמצא' : 'נמצאו'} ${peopleCount(found.length)}`}
      </p>
      {found.length > 0 && <PeopleResults key={query} people={found} now={now} />}
      {canBlock && <BlockCard address={address} />}
      {found.length === 0 && (
        <p className="text-[15px] leading-normal">אולי ההצטרפות הייתה עם כתובת אחרת? אפשר לחפש גם לפי שם או נייד.</p>
      )}
      <button type="button" onClick={onClear} className={`${TEXT} self-center md:self-start`}>
        לנקות את החיפוש
      </button>
    </div>
  );
}
