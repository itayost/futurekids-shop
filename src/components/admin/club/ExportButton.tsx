'use client';

import { Download } from 'lucide-react';
import { saveFile } from '@/lib/admin/api';
import type { Person } from '@/lib/admin/people';
import { buildMembersCsv } from '@/lib/members-csv';
import { SECOND } from '../styles';

const toRow = ({ email, name, joinedAt, removed }: Person) =>
  email ? [{ email, first_name: name || null, created_at: joinedAt, unsubscribed_at: removed?.at ?? null }] : [];

// Everyone with an email, whatever the list shows right now.
export function ExportButton({ people, className }: { people: Person[]; className: string }) {
  const save = () => saveFile(new Blob([buildMembersCsv(people.flatMap(toRow))], { type: 'text/csv;charset=utf-8' }), 'club-members.csv');
  return (
    <button type="button" onClick={save} className={`${SECOND} ${className}`}>
      <Download aria-hidden className="h-5 w-5" />
      להוריד את הרשימה לאקסל
    </button>
  );
}
