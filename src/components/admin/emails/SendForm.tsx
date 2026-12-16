'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import { postSend } from '@/lib/admin/emails-api';
import { durationText } from '@/lib/admin/emails-text';
import { emailPath, EMAILS_PATH } from '@/lib/admin/path';
import { toPeople } from '@/lib/admin/whatsapp-text';
import type { EmailsPayload } from '@/lib/email-campaigns/admin-types';
import { fullSubject } from '@/lib/email-campaigns/content';
import { SENDER_NOT_READY } from '@/lib/email-campaigns/shop';
import type { Audience, EmailCampaign } from '@/lib/email-campaigns/types';
import { Facts } from '../Facts';
import { FormField } from '../FormField';
import { CARD, ERROR, LIVE, NOTE, PRIMARY, SECOND, TEXT } from '../styles';
import { useAction } from '../useAction';
import { useIsHere } from '../useIsHere';
import { EmailSteps } from './EmailSteps';
import { EmailThumb } from './EmailThumb';
import { useEmails } from './EmailsProvider';

const TEXT_OF = {
  recount: 'הרשימה השתנתה בינתיים, אז שום מייל לא יצא. כדאי לבדוק את המספר החדש ולאשר שוב.',
  unclear: 'לא ברור אם השליחה התחילה. אפשר לראות את זה במצב המייל, לפני ששולחים שוב.',
  nobody: 'כרגע אין למי לשלוח: כל חברי המועדון הסירו את עצמם, או שהרשימה ריקה.',
  where: 'משישי ב-16:00 ועד מוצאי שבת השליחה מחכה לבד',
} as const;

const AUDIENCES: { value: Audience; name: string; more: string; countOf: (a: EmailsPayload['audiences']) => number }[] = [
  { value: 'all', name: 'כל חברי המועדון', more: 'מי שהסיר את עצמו לא נספר כאן', countOf: (a) => a.all },
  { value: 'non_buyers', name: 'רק מי שעוד לא קנה', more: 'חברי מועדון שאין להם הזמנה ששולמה', countOf: (a) => a.nonBuyers },
];

// A count the server gave back when the list had changed. It holds only for
// the list it was given against: a list loaded since is newer.
interface Recount {
  audience: Audience;
  count: number;
  against: EmailsPayload;
}

type Problem = { kind: 'told'; text: string } | { kind: 'unclear' } | null;

const ToEmail = ({ id }: { id: number }) => (
  <Link href={emailPath(id)} className={SECOND}>
    למצב המייל
  </Link>
);

// The last question before everyone gets it. The number is never filled in for
// her, so a send is always meant.
export function SendForm({ email, payload }: { email: EmailCampaign; payload: EmailsPayload }) {
  const { guarded, reload } = useEmails();
  const { busy, failed, run } = useAction();
  const router = useRouter();
  const isHere = useIsHere();
  const [audience, setAudience] = useState<Audience>('all');
  const [typed, setTyped] = useState('');
  const [recount, setRecount] = useState<Recount | null>(null);
  const [problem, setProblem] = useState<Problem>(null);

  const countFor = (option: (typeof AUDIENCES)[number]) =>
    recount && recount.audience === option.value && recount.against === payload ? recount.count : option.countOf(payload.audiences);
  const count = countFor(AUDIENCES.find(({ value }) => value === audience) ?? AUDIENCES[0]);
  const to = toPeople(count);
  // A real send waits for the shop address and the email service settings; a dry run sends nothing.
  const isSenderMissing = !payload.dryRun && !payload.senderReady;
  const isConfirmed = typed.trim() === String(count);
  const isUnclear = problem?.kind === 'unclear' || failed;

  const choose = (value: Audience) => {
    setAudience(value);
    // A number typed for one list does not confirm another.
    setTyped('');
    setProblem(null);
  };

  const start = () =>
    run(async () => {
      setProblem(null);
      const result = await guarded(
        postSend(email.id, { audience, confirmedCount: count, revision: email.revision, dryRun: payload.dryRun })
      );
      if ('kind' in result) {
        setProblem(result.kind === 'refused' ? { kind: 'told', text: result.text } : { kind: 'unclear' });
        return;
      }
      if ('count' in result) {
        setRecount({ audience, count: result.count, against: payload });
        setTyped('');
        setProblem({ kind: 'told', text: TEXT_OF.recount });
        void reload();
        return;
      }
      // Loaded before she gets there: the email's page must already know.
      await reload();
      if (isHere.current) router.replace(emailPath(email.id));
    });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isConfirmed && !isSenderMissing) void start();
  };

  if (isUnclear) {
    return (
      <>
        <p role="alert" className={ERROR}>
          {TEXT_OF.unclear}
        </p>
        <ToEmail id={email.id} />
      </>
    );
  }

  return (
    <>
      <EmailSteps at={3} />
      {count > 0 && (
        <>
          <h2 className="text-[26px] font-black leading-tight text-ink-strong">
            {payload.dryRun ? `לתרגל שליחה ${to}?` : `לשלוח ${to}?`}
          </h2>
          <div className="flex items-center gap-3 rounded-[14px] border-2 border-ink bg-white px-3.5 py-3">
            <EmailThumb imageUrl={email.content.imageUrl} isDraft={false} />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="break-words font-bold leading-snug text-ink-strong">{fullSubject(email.content.subject, 'real')}</span>
              {email.testedRevision === email.revision && <span className="text-sm leading-normal text-quiet">נבדק אצלך</span>}
            </div>
          </div>
        </>
      )}
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 p-0 font-black text-ink-strong">למי</legend>
        <div className="divide-y divide-rule overflow-hidden rounded-[14px] border-2 border-ink bg-white">
          {AUDIENCES.map((option) => (
            <label
              key={option.value}
              className={`flex min-h-[60px] cursor-pointer items-start gap-3 px-3.5 py-3 hover:bg-yellow-100 ${audience === option.value ? 'bg-pink-wash' : ''}`}
            >
              <input
                type="radio"
                name="who"
                checked={audience === option.value}
                onChange={() => choose(option.value)}
                className="mt-0.5 h-[22px] w-[22px] shrink-0 accent-marker-pink-deep"
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-bold leading-snug text-ink-strong">
                  {option.name}: {countFor(option)}
                </span>
                <span className="text-sm leading-normal text-quiet">{option.more}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {count === 0 ? (
        <p className={NOTE}>{TEXT_OF.nobody}</p>
      ) : (
        <>
          <Facts
            facts={[
              { name: 'מתי', value: payload.quiet ? 'מתחילים כשייגמרו שעות השקט' : 'מתחילים עכשיו', more: TEXT_OF.where },
              {
                name: 'כמה זמן',
                value: durationText(count, payload.batchSize),
                more: 'המיילים יוצאים במנות קטנות, כדי שלא ייחשבו לספאם',
              },
            ]}
          />
          {isSenderMissing && <p className={NOTE}>{SENDER_NOT_READY}</p>}
          <form onSubmit={submit} noValidate className={`${CARD} flex flex-col gap-3.5 p-[18px]`}>
            <p className="font-bold leading-normal text-ink-strong">
              {payload.dryRun ? 'זה תרגול. אף אחד לא יקבל כלום.' : 'שליחה אמיתית. מייל שיצא אי אפשר להחזיר.'}
            </p>
            <FormField
              label={`כדי לאשר, כותבים כאן ${count}`}
              value={typed}
              onChange={setTyped}
              inputMode="numeric"
              dir="ltr"
              autoComplete="off"
              hint="כך לא שולחים בטעות."
            />
            <div role="alert" className={LIVE}>
              {problem?.kind === 'told' && <p className={ERROR}>{problem.text}</p>}
            </div>
            <button type="submit" disabled={busy || !isConfirmed || isSenderMissing} className={PRIMARY}>
              <Send aria-hidden className="h-5 w-5" />
              {busy ? 'מתחיל...' : payload.dryRun ? 'להתחיל את התרגול' : `לשלוח ${to}`}
            </button>
          </form>
        </>
      )}
      <div className="flex justify-center">
        <Link href={EMAILS_PATH} className={TEXT}>
          עוד לא, לחזור למיילים
        </Link>
      </div>
    </>
  );
}
