'use client';

import { LoadNotice } from '../LoadNotice';
import { useClub } from './ClubProvider';

export function ClubLoadState() {
  const { people, loadFailed, reload } = useClub();
  return <LoadNotice what="חברי המועדון" isLoaded={people !== null} failed={loadFailed} onRetry={reload} />;
}
