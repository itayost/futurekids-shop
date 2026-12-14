'use client';

import { useState } from 'react';
import type { Person } from '@/lib/admin/people';
import { TEXT } from '../styles';
import { PeopleRows } from './PeopleRows';
import { PeopleTable } from './PeopleTable';

const PAGE_SIZE = 50;

// The same people twice: rows for a phone, a table for a computer.
export function PeopleResults({ people, now }: { people: Person[]; now: Date }) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = people.slice(0, limit);

  return (
    <div className="flex flex-col gap-3">
      <PeopleRows people={shown} now={now} />
      <PeopleTable people={shown} now={now} />
      {people.length > limit && (
        <div className="flex items-center justify-center gap-3">
          <span className="text-[15px] text-quiet">{`מוצגים ${limit} מתוך ${people.length}`}</span>
          <button type="button" onClick={() => setLimit(limit + PAGE_SIZE)} className={TEXT}>
            להציג עוד
          </button>
        </div>
      )}
    </div>
  );
}
