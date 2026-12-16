'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy } from 'lucide-react';
import { postCopy } from '@/lib/admin/emails-api';
import { audienceName, handledOf, OTHER_MODE_HERE, timeLeftText } from '@/lib/admin/emails-text';
import { clockText, formatDay } from '@/lib/admin/orders-text';
import { emailPath } from '@/lib/admin/path';
import { israelDay } from '@/lib/israel-time';
import type { EmailCampaign, EmailResults } from '@/lib/email-campaigns/types';
import { LoadNotice } from '../LoadNotice';
import { ERROR, LIVE, SECOND } from '../styles';
import { useAction } from '../useAction';
import { useIsHere } from '../useIsHere';
import { EmailProgress } from './EmailProgress';
import { useEmails } from './EmailsProvider';
import { ResultCounts } from './ResultCounts';
import { ResultMail } from './ResultMail';
import { ResumeEmail } from './ResumeEmail';
import { StopEmail } from './StopEmail';
import { useEmailRecord } from './useEmailRecord';

const COPY_UNCLEAR = 'לא ברור אם ההעתקה עבדה. כדאי להציץ ברשימת המיילים לפני שמנסים שוב.';

// "נשלח ב-6.12, מ-10:05 עד 10:16, לכל חברי המועדון".
function sentLine(email: EmailCampaign, now: Date): string {
  const { startedAt, finishedAt, audience, dryRun } = email;
  const day = startedAt ? formatDay(israelDay(new Date(startedAt)), now) : '';
  const from = clockText(startedAt);
  const until = clockText(finishedAt);
  const when = [day && `ב-${day}`, from && (until ? `מ-${from} עד ${until}` : `מ-${from}`)].filter(Boolean).join(', ');
  const to = audience ? `, ${audience === 'all' ? 'לכל חברי המועדון' : `ל${audienceName(audience)}`}` : '';
  return `${dryRun ? 'תרגול' : 'נשלח'} ${when}${to}`.replace(/\s+/g, ' ').trim();
}

// batchSize is null when no time left should be said.
function OnItsWay({ email, results, batchSize, onChanged }: { email: EmailCampaign; results: EmailResults | null; batchSize: number | null; onChanged: () => Promise<void> }) {
  const handled = results ? handledOf(results) : 0;
  const total = results?.total ?? 0;
  const isPaused = email.status === 'paused';
  return (
    <div className="flex flex-col gap-3">
      <EmailProgress row={{ status: email.status, handled, total }} />
      <p className="font-bold leading-snug text-ink">{email.dryRun ? `תרגול: ${handled} מתוך ${total}. שום מייל לא יצא` : `יצא ל-${handled} מתוך ${total}`}</p>
      {!isPaused && !email.dryRun && batchSize !== null && total > handled && <p className="leading-normal">{timeLeftText(total - handled, batchSize)}</p>}
      {isPaused && email.note.trim() && <p className="break-words font-bold leading-normal text-ink-strong">{email.note.trim()}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {isPaused && <ResumeEmail id={email.id} onResumed={onChanged} />}
      </div>
      <StopEmail id={email.id} onStopped={onChanged} />
    </div>
  );
}

// An email that is not a draft: how it goes, and what became of it.
export function ResultScreen({ id }: { id: number }) {
  const { payload, now, reload: reloadList, guarded } = useEmails();
  const { record, loadFailed, reload } = useEmailRecord(id, true);
  const { busy, failed, run } = useAction();
  const router = useRouter();
  const isHere = useIsHere();
  const [said, setSaid] = useState<string | null>(null);

  // The list learns of an end she did not cause: the last of it went out.
  const status = record?.email.status;
  const before = useRef(status);
  useEffect(() => {
    if (before.current === 'sending' && status !== undefined && status !== 'sending') void reloadList();
    before.current = status;
  }, [status, reloadList]);

  const copy = () =>
    run(async () => {
      setSaid(null);
      const result = await guarded(postCopy(id, crypto.randomUUID()));
      if ('kind' in result) {
        setSaid(result.kind === 'refused' ? result.text : COPY_UNCLEAR);
        return;
      }
      await reloadList();
      if (isHere.current) router.push(emailPath(result.id));
    });

  if (!record) return <LoadNotice what="פרטי המייל" isLoaded={false} failed={loadFailed} onRetry={() => void reload()} />;
  const { email, results } = record;
  const isOpen = email.status === 'sending' || email.status === 'paused';
  const isOtherMode = isOpen && payload !== null && email.dryRun !== payload.dryRun;
  // No time left is promised for a send that will not go on, or that waits out quiet hours.
  const isTimed = payload !== null && !isOtherMode && !payload.quiet;

  return (
    <div className="flex flex-col gap-[18px]">
      <LoadNotice what="פרטי המייל" isLoaded failed={loadFailed} onRetry={() => void reload()} />
      {isOpen && <OnItsWay email={email} results={results} batchSize={isTimed ? payload.batchSize : null} onChanged={reload} />}
      {isOtherMode && <p className="font-bold leading-normal text-ink-strong">{OTHER_MODE_HERE}</p>}
      {email.status === 'done' && (
        <p className="flex items-center gap-2 text-[15px] font-bold leading-snug text-ink">
          <Check aria-hidden className="h-[18px] w-[18px] shrink-0" strokeWidth={2.5} />
          <span>{sentLine(email, now)}</span>
        </p>
      )}
      {results && results.cancelled > 0 && <p className="leading-normal">השליחה נעצרה באמצע, ו-{results.cancelled} לא קיבלו.</p>}
      {results && email.dryRun && (
        <p className="font-bold leading-normal text-ink-strong">תרגול: {results.dryRun} היו מקבלים את המייל. שום מייל לא יצא.</p>
      )}
      {results && !email.dryRun && <ResultCounts results={results} />}
      <ResultMail content={email.content} />
      <div role="alert" className={LIVE}>
        {(said !== null || failed) && <p className={ERROR}>{said ?? 'שגיאה, כדאי לנסות שוב.'}</p>}
      </div>
      <button type="button" disabled={busy} onClick={() => void copy()} className={SECOND}>
        <Copy aria-hidden className="h-5 w-5" />
        להעתיק למייל חדש
      </button>
    </div>
  );
}
