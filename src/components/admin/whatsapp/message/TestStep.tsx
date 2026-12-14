'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { CircleAlert, Pencil, Send, Smartphone, UserPlus } from 'lucide-react';
import { editMessagePath, sendMessagePath } from '@/lib/admin/path';
import { sendTest, type TestResult } from '@/lib/admin/whatsapp-api';
import type { MarketingMessage } from '@/lib/wa-marketing/types';
import { FormField } from '../../FormField';
import { LIVE, PRIMARY, SECOND, TEXT } from '../../styles';
import { useAction } from '../../useAction';
import { Row, Sheet } from '../Row';
import { Steps } from '../Steps';
import { useWhatsapp } from '../WhatsappProvider';
import { StepCard } from './StepCard';

const UNCLEAR_TEXT = 'לא ברור אם ההודעה נשלחה. כדאי לבדוק בטלפון לפני ששולחים שוב.';
const JOIN_PATH = '/#club';

type Arrived = Extract<TestResult['kind'], 'sent' | 'practised'>;

const STATUS = { none: 'Meta אישרה', sent: 'נשלחה אל', practised: 'תרגול: לא נשלח כלום' } as const;
const TITLES = { none: 'קודם רואים אותה בטלפון', sent: 'הגיעה ונראית טוב?', practised: 'כך בודקים הודעה' } as const;

// Approved: she sees it on her own phone before everyone does.
export function TestStep({ message }: { message: MarketingMessage }) {
  const { guarded } = useWhatsapp();
  const { busy, run } = useAction();
  const [phone, setPhone] = useState('');
  const [fieldError, setFieldError] = useState<string>();
  const [problem, setProblem] = useState<string | null>(null);
  const [arrived, setArrived] = useState<Arrived | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const send = async () => {
    const result = await guarded(sendTest(message.id, phone.trim()));
    if (result.kind === 'sent' || result.kind === 'practised') return setArrived(result.kind);
    setProblem(result.kind === 'refused' ? result.text : UNCLEAR_TEXT);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setProblem(null);
    if (phone.trim() === '') {
      setFieldError('צריך לכתוב מספר נייד.');
      input.current?.focus();
      return;
    }
    void run(send);
  };

  return (
    <>
      <Steps at={3} />
      <StepCard
        tone={arrived === 'practised' ? 'over' : 'good'}
        status={
          <span role="status" aria-label="הבדיקה">
            {STATUS[arrived ?? 'none']} {arrived === 'sent' && <span dir="ltr">{phone.trim()}</span>}
          </span>
        }
        title={TITLES[arrived ?? 'none']}
      >
        {arrived ? (
          <>
            <p className="leading-normal">
              {arrived === 'sent'
                ? 'היא אמורה להגיע תוך דקה. כדאי ללחוץ על הכפתור ולראות שהוא פותח את הדף הנכון.'
                : 'כשהתרגול ייגמר, ההודעה תגיע מכאן לטלפון שלך לפני שהיא יוצאת לכולם.'}
            </p>
            <Link href={sendMessagePath(message.id)} className={PRIMARY}>
              {arrived === 'sent' ? 'כן, להמשיך לשליחה' : 'להמשיך לשליחה'}
            </Link>
            <button type="button" onClick={() => setArrived(null)} className={SECOND}>
              <Smartphone aria-hidden className="h-5 w-5" />
              לשלוח אליי שוב
            </button>
          </>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-3.5">
            <p className="leading-normal">ההודעה תגיע רק למספר הזה.</p>
            <FormField
              ref={input}
              label="המספר שלי"
              value={phone}
              onChange={(value) => {
                setPhone(value);
                setFieldError(undefined);
              }}
              type="tel"
              dir="ltr"
              autoComplete="tel"
              hint="רק מספר שהצטרף למועדון. הוא יקבל את ההודעה שוב כשהיא תישלח לכולם."
              error={fieldError}
            />
            {/* The empty box stays, so that a screen reader hears the text when it comes. */}
            <div role="alert" className={LIVE}>
              {problem && (
                <p className="flex items-start gap-2 font-bold leading-normal text-brick">
                  <CircleAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
                  <span className="min-w-0 break-words">{problem}</span>
                </p>
              )}
            </div>
            <button type="submit" disabled={busy} className={PRIMARY}>
              <Send aria-hidden className="h-5 w-5" />
              {busy ? 'שולח אליי...' : 'לשלוח אליי'}
            </button>
          </form>
        )}
      </StepCard>
      <Sheet>
        {!arrived && (
          <Row
            lead={<UserPlus aria-hidden className="h-[22px] w-[22px] shrink-0" />}
            title="המספר שלי עוד לא במועדון"
            more="מצטרפים באתר, כמו כל לקוח"
            href={JOIN_PATH}
          />
        )}
        <Row
          lead={<Pencil aria-hidden className="h-[22px] w-[22px] shrink-0" />}
          title="לתקן את ההודעה"
          more="הודעה מתוקנת צריכה אישור חדש של Meta"
          href={editMessagePath(message.id)}
        />
      </Sheet>
      {!arrived && (
        <div className="flex justify-center">
          <Link href={sendMessagePath(message.id)} className={TEXT}>
            לדלג על הבדיקה
          </Link>
        </div>
      )}
    </>
  );
}
