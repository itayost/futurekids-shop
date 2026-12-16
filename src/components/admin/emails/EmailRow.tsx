'use client';

import { emailName, isOtherMode, listLine, OTHER_MODE_LINE } from '@/lib/admin/emails-text';
import { emailPath } from '@/lib/admin/path';
import type { EmailListRow } from '@/lib/email-campaigns/types';
import { Row } from '../whatsapp/Row';
import { EmailProgress } from './EmailProgress';
import { EmailThumb } from './EmailThumb';
import { ResumeEmail } from './ResumeEmail';

export function EmailRow({ row, now, dryRun, batchSize }: { row: EmailListRow; now: Date; dryRun: boolean; batchSize: number }) {
  const isOpen = row.status === 'sending' || row.status === 'paused';
  const isStale = isOpen && isOtherMode(row, dryRun);
  const isPaused = row.status === 'paused';

  const more = (
    <span className="flex flex-col gap-1.5">
      {row.status === 'sending' && <EmailProgress row={row} />}
      <span className={isOpen ? 'font-bold text-ink' : ''}>{listLine(row, now, batchSize)}</span>
      {isStale && <span className="font-bold text-ink-strong">{OTHER_MODE_LINE}</span>}
    </span>
  );

  return (
    <Row
      lead={<EmailThumb imageUrl={row.imageUrl} isDraft={row.status === 'draft'} />}
      title={emailName(row)}
      more={more}
      href={emailPath(row.id)}
      after={
        isPaused && (
          <div className="flex flex-wrap items-center gap-3 px-3.5 pb-3">
            <ResumeEmail id={row.id} />
          </div>
        )
      }
    />
  );
}
