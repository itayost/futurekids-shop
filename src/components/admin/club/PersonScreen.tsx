'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import type { Person } from '@/lib/admin/people';
import { personName } from '@/lib/admin/people-text';
import { CLUB_PATH } from '@/lib/admin/path';
import { PageHeader } from '../PageHeader';
import { ClubLoadState } from './ClubLoadState';
import { useClub } from './ClubProvider';

interface Props {
  back?: (person: Person) => { href: string; label: string };
  children: (person: Person, now: Date) => React.ReactNode;
}

const TO_CLUB = { href: CLUB_PATH, label: 'למועדון' };

// The frame of a screen about one person: finds them by the id in the address.
export function PersonScreen({ back, children }: Props) {
  const { id } = useParams<{ id: string }>();
  const { people, now, setNotice } = useClub();
  const person = people?.find((candidate) => candidate.id === id);

  // What the list announced belongs to the list.
  useEffect(() => setNotice(null), [setNotice]);

  const title = person ? personName(person) : people ? 'לא מצאנו את האדם הזה' : 'מועדון';
  return (
    <>
      <PageHeader title={title} back={(person && back?.(person)) ?? TO_CLUB} />
      <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0">
        <ClubLoadState />
        {person && children(person, now)}
        {people && !person && <p className="leading-normal">אפשר לחפש ברשימת המועדון לפי שם, מייל או נייד.</p>}
      </div>
    </>
  );
}
