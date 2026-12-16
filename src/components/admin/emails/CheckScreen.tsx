'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, ChevronLeft, Mail } from 'lucide-react';
import { postTest } from '@/lib/admin/emails-api';
import { emailPath, emailSendPath, EMAILS_PATH } from '@/lib/admin/path';
import { clockText } from '@/lib/admin/orders-text';
import { CARD, ERROR, LIVE, PRIMARY, SECOND, TEXT } from '../styles';
import { FormField } from '../FormField';
import { useAction } from '../useAction';
import { EmailSteps } from './EmailSteps';
import { EmailStepScreen, type EmailStepView } from './EmailStepScreen';
import { useEmails } from './EmailsProvider';
import { InboxLine } from './InboxLine';

const TEXT_OF = {
  sentOn: (time: string) => `נשלח ב-${time}. לא הגיע תוך דקה? כדאי להציץ גם בתיקיית הספאם.`,
  changed: 'הנוסח השתנה בזמן הבדיקה. כדאי לשלוח בדיקה נוספת.',
  unclear: 'לא ברור אם הבדיקה יצאה. כדאי להציץ בתיבת הדואר, ואם היא לא שם, לנסות שוב.',
  failed: 'שגיאה, כדאי לנסות שוב.',
  waiting: 'אפשר להמשיך אחרי שהבדיקה אצלך יצאה.',
} as const;

// What the last try said: a sent test, or why not.
type Said = { kind: 'sent' } | { kind: 'changed' } | { kind: 'told'; text: string };

function Check({ email, reload }: EmailStepView) {
  const { payload, guarded } = useEmails();
  const { busy, failed, run } = useAction();
  const router = useRouter();
  const [to, setTo] = useState('');
  const [said, setSaid] = useState<Said | null>(null);
  const [time, setTime] = useState('');

  // A dry run sends nothing, so it needs no test, and the shop address may be empty.
  const isOpen = email.testedRevision === email.revision || payload?.dryRun === true;
  const address = to.trim();

  const test = () =>
    run(async () => {
      setSaid(null);
      const result = await guarded(postTest(email.id, { to: address, revision: email.revision }));
      if ('kind' in result) {
        setSaid({ kind: 'told', text: result.kind === 'refused' ? result.text : TEXT_OF.unclear });
        return;
      }
      setTime(clockText(result.sentAt));
      setSaid({ kind: result.tested ? 'sent' : 'changed' });
      await reload();
    });

  return (
    <>
      <EmailSteps at={2} />
      <section className={`${CARD} flex flex-col gap-3.5 p-[18px]`}>
        <h2 className="text-[22px] font-black leading-tight text-ink-strong">קודם רואים אותו אצלך</h2>
        <p className="leading-normal">המייל יגיע רק לכתובת הזאת, עם &quot;בדיקה&quot; בתחילת הנושא.</p>
        <FormField label="המייל שלי" type="email" value={to} onChange={setTo} dir="ltr" autoComplete="email" />
        <button type="button" disabled={busy || address === ''} onClick={() => void test()} className={SECOND}>
          <Mail aria-hidden className="h-5 w-5" />
          {busy ? 'שולחים...' : 'לשלוח אליי'}
        </button>
        <div role="status" className="empty:hidden">
          {said?.kind === 'sent' && (
            <p className="flex items-start gap-2 text-[15px] font-bold leading-snug text-done">
              <CheckCircle2 aria-hidden className="mt-0.5 h-[18px] w-[18px] shrink-0" strokeWidth={2.5} />
              <span>{TEXT_OF.sentOn(time)}</span>
            </p>
          )}
          {said?.kind === 'changed' && <p className="font-bold leading-snug text-ink-strong">{TEXT_OF.changed}</p>}
        </div>
        <div role="alert" className={LIVE}>
          {said?.kind === 'told' && <p className={ERROR}>{said.text}</p>}
          {failed && <p className={ERROR}>{TEXT_OF.failed}</p>}
        </div>
      </section>
      <div className="flex flex-col gap-1.5">
        <button type="button" disabled={!isOpen} onClick={() => router.push(emailSendPath(email.id))} className={PRIMARY}>
          נראה טוב, להמשיך לשליחה
          <ChevronLeft aria-hidden className="h-5 w-5" />
        </button>
        {!isOpen && <p className="text-center text-sm leading-normal text-quiet">{TEXT_OF.waiting}</p>}
        <Link href={emailPath(email.id)} className={`${TEXT} justify-center`}>
          משהו לא נראה טוב, לחזור לכתיבה
        </Link>
      </div>
      <InboxLine content={email.content} time={time} />
    </>
  );
}

export function CheckScreen() {
  return (
    <EmailStepScreen
      back={(email) => ({ href: email ? emailPath(email.id) : EMAILS_PATH, label: 'לכתיבה' })}
      sentText="המייל הזה כבר יצא, אז אי אפשר לבדוק אותו שוב."
    >
      {(view) => <Check {...view} />}
    </EmailStepScreen>
  );
}
