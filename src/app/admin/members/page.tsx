'use client';

import { ClubLoadState } from '@/components/admin/club/ClubLoadState';
import { useClub } from '@/components/admin/club/ClubProvider';
import { ExportButton } from '@/components/admin/club/ExportButton';
import { Found } from '@/components/admin/club/Found';
import { PeopleResults } from '@/components/admin/club/PeopleResults';
import { FilterBar } from '@/components/admin/FilterBar';
import { SearchField } from '@/components/admin/SearchField';
import { Toast } from '@/components/admin/Toast';
import { countPeople, peopleInFilter, type PeopleFilter } from '@/lib/admin/people';

const FILTERS: { value: PeopleFilter; label: string }[] = [
  { value: 'all', label: 'כולם' },
  { value: 'whatsapp', label: 'וואטסאפ' },
  { value: 'cart', label: 'סל פתוח' },
  { value: 'removed', label: 'הוסרו' },
];

const EMPTY: Record<PeopleFilter, string> = {
  all: 'עוד אין חברים במועדון. מי שיצטרף באתר יופיע כאן.',
  whatsapp: 'עוד אף אחד לא הצטרף לוואטסאפ. מצטרפים באתר, בחלון של המועדון.',
  cart: 'אין כרגע סלים פתוחים.',
  removed: 'אף אחד לא הוסר.',
};

export default function ClubPage() {
  const { people, now, view, setView, notice, setNotice } = useClub();
  const { query, filter } = view;

  const content = () => {
    if (!people) return null;
    const listed = peopleInFilter(people, filter);
    const isSearching = query.trim() !== '';

    return (
      <>
        <div className="flex flex-col gap-[18px] md:flex-row md:flex-wrap md:items-end">
          <div className="md:w-[400px]">
            <SearchField label="חיפוש לפי שם, מייל או נייד" value={query} onChange={(next) => setView({ ...view, query: next })} />
          </div>
          {!isSearching && (
            <FilterBar
              label="את מי להציג"
              options={FILTERS}
              counts={countPeople(people)}
              value={filter}
              onChange={(next) => setView({ ...view, filter: next })}
            />
          )}
          <div className="ms-auto hidden md:block">
            <ExportButton people={people} />
          </div>
        </div>
        {isSearching ? (
          <Found people={people} query={query} now={now} onClear={() => setView({ ...view, query: '' })} />
        ) : (
          <>
            {filter === 'removed' && (
              <p className="text-[15px] leading-normal">
                לכתובות ולמספרים שכאן לא נשלחת שום הודעה שיווקית. רק מי שהוסר יכול לבחור לחזור.
              </p>
            )}
            {listed.length === 0 ? (
              <p className="text-[15px]">{EMPTY[filter]}</p>
            ) : (
              <PeopleResults key={filter} people={listed} now={now} />
            )}
          </>
        )}
        <div className="grid md:hidden">
          <ExportButton people={people} />
        </div>
      </>
    );
  };

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px] px-4 pt-5 md:gap-6 md:px-6 md:pt-7">
      <Toast text={notice} onClose={() => setNotice(null)} />
      <ClubLoadState />
      {content()}
    </div>
  );
}
