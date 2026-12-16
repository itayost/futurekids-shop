'use client';

import { useState } from 'react';
import { Mail, Pencil } from 'lucide-react';
import { postResume } from '@/lib/admin/emails-api';
import { emailName, isOtherMode, listLine, OTHER_MODE_LINE } from '@/lib/admin/emails-text';
import { emailPath } from '@/lib/admin/path';
import type { EmailListRow } from '@/lib/email-campaigns/types';
import { SECOND } from '../styles';
import { Row } from '../whatsapp/Row';
import { EmailProgress } from './EmailProgress';
import { useEmails } from './EmailsProvider';

const FAILED = 'שגיאה, כדאי לנסות שוב.';
const UNCLEAR = 'לא ברור אם ההמשך עבד. כדאי לרענן את העמוד ולבדוק.';

function Thumb({ row }: { row: EmailListRow }) {
  const frame = 'h-14 w-11 shrink-0 rounded-md border-2 border-ink';
  if (row.imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- already small, and kept outside this site
    return <img src={row.imageUrl} alt="" loading="lazy" className={`${frame} object-cover`} />;
  }
  const Icon = row.status === 'draft' ? Pencil : Mail;
  return (
    <span className={`${frame} flex items-center justify-center bg-field-fill text-quiet`}>
      <Icon aria-hidden className="h-5 w-5" />
    </span>
  );
}

// The button that takes a stopped send up again. A refusal takes its place.
function Resume({ id }: { id: number }) {
  const { reload, guarded } = useEmails();
  const [isWorking, setIsWorking] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const go = async () => {
    setIsWorking(true);
    try {
      const result = await guarded(postResume(id));
      if ('kind' in result) setSaid(result.kind === 'refused' ? result.text : UNCLEAR);
      else await reload();
    } catch {
      setSaid(FAILED);
    } finally {
      setIsWorking(false);
    }
  };

  if (said !== null) return <p role="alert" className="break-words text-sm font-bold leading-snug text-brick">{said}</p>;
  return (
    <button type="button" onClick={() => void go()} disabled={isWorking} className={SECOND}>
      להמשיך
    </button>
  );
}

export function EmailRow({ row, now, dryRun }: { row: EmailListRow; now: Date; dryRun: boolean }) {
  const isOpen = row.status === 'sending' || row.status === 'paused';
  const isStale = isOpen && isOtherMode(row, dryRun);
  const isPaused = row.status === 'paused';

  const more = (
    <span className="flex flex-col gap-1.5">
      {row.status === 'sending' && <EmailProgress row={row} />}
      <span className={isOpen ? 'font-bold text-ink' : ''}>{listLine(row, now)}</span>
      {isStale && <span className="font-bold text-ink-strong">{OTHER_MODE_LINE}</span>}
    </span>
  );

  return (
    <Row
      lead={<Thumb row={row} />}
      title={emailName(row)}
      more={more}
      href={emailPath(row.id)}
      after={
        isPaused && (
          <div className="flex flex-wrap items-center gap-3 px-3.5 pb-3">
            <Resume id={row.id} />
          </div>
        )
      }
    />
  );
}
