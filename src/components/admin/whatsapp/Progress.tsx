import type { CampaignRow } from '@/lib/wa-marketing/types';
import { sendSize } from '@/lib/admin/whatsapp-text';

// How many of a send's people had their turn.
export function Progress({ send }: { send: CampaignRow }) {
  const size = sendSize(send);
  const past = size - send.counts.waiting;
  return (
    <div
      role="progressbar"
      aria-label="כמה כבר עברו"
      aria-valuemin={0}
      aria-valuemax={size}
      aria-valuenow={past}
      className="h-5 overflow-hidden rounded-[10px] border-2 border-ink bg-white"
    >
      <div
        className={`h-full border-e-2 border-ink ${send.status === 'paused' ? 'bg-rule' : 'bg-done'}`}
        style={{ width: `${size === 0 ? 0 : (past / size) * 100}%` }}
      />
    </div>
  );
}
