import { resultRows } from '@/lib/admin/emails-text';
import type { EmailResults } from '@/lib/email-campaigns/types';
import { SHEET } from '../styles';

// What became of the people an email went to.
export function ResultCounts({ results }: { results: EmailResults }) {
  return (
    <dl className={SHEET}>
      {resultRows(results).map(({ name, note, value, isAccent }) => (
        <div key={name} className="flex items-center justify-between gap-3 px-3.5 py-3">
          <div className="flex flex-col gap-0.5">
            <dt className="font-bold leading-snug text-ink-strong">{name}</dt>
            {note && <span className="text-sm leading-normal text-quiet">{note}</span>}
          </div>
          <dd className={`text-2xl font-black tabular-nums ${isAccent ? 'text-marker-pink-deep' : 'text-ink-strong'}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
