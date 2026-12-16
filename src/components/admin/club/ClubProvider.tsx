'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { PeopleFilter, Person } from '@/lib/admin/people';
import { fetchPeople, removeAddress } from '@/lib/admin/people-api';
import { useLoaded } from '../useLoaded';

// What the list shows. Kept here and not in the address, so that coming back
// from a person finds it again and no customer's details land in a URL.
export interface ClubView {
  query: string;
  filter: PeopleFilter;
}

interface ClubContextValue {
  // null until the first load ends.
  people: Person[] | null;
  now: Date;
  loadFailed: boolean;
  reload: () => Promise<void>;
  // Takes an email or a number off all marketing, then shows the list of the
  // removed with `notice` above it. Throws when it did not go through.
  remove: (address: string, notice: string) => Promise<void>;
  view: ClubView;
  setView: (view: ClubView) => void;
  notice: string | null;
  setNotice: (notice: string | null) => void;
}

const ClubContext = createContext<ClubContextValue | null>(null);

export function useClub(): ClubContextValue {
  const value = useContext(ClubContext);
  if (!value) throw new Error('useClub needs a ClubProvider');
  return value;
}

export function ClubProvider({ children }: { children: React.ReactNode }) {
  const { data: people, now, loadFailed, reload, guarded } = useLoaded(fetchPeople);
  // The WhatsApp screens lead to their own list.
  const opensOnWhatsapp = useSearchParams().get('show') === 'whatsapp';
  const [view, setView] = useState<ClubView>({ query: '', filter: opensOnWhatsapp ? 'whatsapp' : 'all' });
  const [notice, setNotice] = useState<string | null>(null);

  const remove = useCallback(
    async (address: string, done: string) => {
      await guarded(removeAddress(address));
      // The server joins an email with its numbers, so its list is the one to show.
      await reload();
      setView({ query: '', filter: 'removed' });
      setNotice(done);
    },
    [guarded, reload]
  );

  const value = useMemo(
    () => ({ people, now, loadFailed, reload, remove, view, setView, notice, setNotice }),
    [people, now, loadFailed, reload, remove, view, notice]
  );

  return <ClubContext value={value}>{children}</ClubContext>;
}
