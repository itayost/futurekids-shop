import type { EmailListRow } from '@/lib/email-campaigns/types';

// How many of an email's people had their turn.
export function EmailProgress({ row }: { row: Pick<EmailListRow, 'status' | 'handled' | 'total'> }) {
  const { handled, total } = row;
  return (
    <div
      role="progressbar"
      aria-label="כמה כבר עברו"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={handled}
      className="h-2.5 overflow-hidden rounded-[5px] border-2 border-ink bg-white"
    >
      <div
        className={`h-full ${row.status === 'paused' ? 'bg-rule' : 'bg-marker-pink-deep'}`}
        style={{ width: `${total === 0 ? 0 : Math.min(100, (handled / total) * 100)}%` }}
      />
    </div>
  );
}
