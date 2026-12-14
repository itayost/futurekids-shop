'use client';

import { useState } from 'react';
import { CircleX, CreditCard, Play } from 'lucide-react';
import { alreadyGotText, finishEarlyText, peopleStillWait, stoppedReason } from '@/lib/admin/whatsapp-text';
import { MANUAL_PAUSE_NOTE, PAYMENT_NOTE } from '@/lib/wa-marketing/message-notes';
import type { CampaignRow } from '@/lib/wa-marketing/types';
import { ConfirmStep } from '../../ConfirmStep';
import { ERROR, LIVE, PRIMARY, SECOND } from '../../styles';
import { Progress } from '../Progress';
import { Row, Sheet } from '../Row';
import { Steps } from '../Steps';
import { StepCard } from './StepCard';
import { useSendChange } from './useSendChange';

const META_PAYMENTS = 'https://business.facebook.com/billing_hub/';

interface ReasonProps {
  send: CampaignRow;
  // The way on, once nothing is in its way.
  goOn: (label: string, isMain?: boolean) => React.ReactNode;
}

function ByHand({ send, goOn }: ReasonProps) {
  return (
    <StepCard tone="waiting" status="עצרת את השליחה" title={peopleStillWait(send.counts.waiting)}>
      <Progress send={send} />
      <p className="leading-normal">{alreadyGotText(send)} כשממשיכים, השליחה ממשיכה מאותו מקום.</p>
      {goOn('להמשיך לשלוח')}
    </StepCard>
  );
}

function ByPayment({ send, goOn }: ReasonProps) {
  return (
    <StepCard tone="bad" status="נעצרה באמצע" title="Meta לא קיבלה את התשלום" isAlarm>
      <Progress send={send} />
      <p className="leading-normal">
        {peopleStillWait(send.counts.waiting)}. {alreadyGotText(send)}
      </p>
      <p className="leading-normal">
        צריך להוסיף אמצעי תשלום תקין בחשבון הוואטסאפ של KidCode, ואז לחזור לכאן ולהמשיך.
      </p>
      <a href={META_PAYMENTS} target="_blank" rel="noreferrer" className={PRIMARY}>
        <CreditCard aria-hidden className="h-5 w-5" />
        לפתוח את התשלומים ב-Meta
      </a>
      {goOn('התשלום תוקן, להמשיך לשלוח', false)}
    </StepCard>
  );
}

function ByMeta({ send, goOn }: ReasonProps) {
  return (
    <StepCard tone="bad" status="נעצרה באמצע" title={peopleStillWait(send.counts.waiting)} isAlarm>
      <Progress send={send} />
      <p className="break-words leading-normal">{stoppedReason(send)}</p>
      <p className="leading-normal">{alreadyGotText(send)}</p>
      {goOn('לנסות להמשיך')}
    </StepCard>
  );
}

const REASONS: Record<string, typeof ByMeta> = { [MANUAL_PAUSE_NOTE]: ByHand, [PAYMENT_NOTE]: ByPayment };

export function StoppedStep({ send }: { send: CampaignRow }) {
  const { busy, failed, change } = useSendChange(send);
  const [isEnding, setEnding] = useState(false);
  const left = send.counts.waiting;
  const Reason = REASONS[send.note] ?? ByMeta;
  const error = failed && <p className={ERROR}>השינוי לא נשמר. אפשר לנסות שוב.</p>;

  if (isEnding) {
    return (
      <ConfirmStep
        title={`${finishEarlyText(left)}?`}
        confirmLabel="לסיים את השליחה"
        keepLabel="עוד לא"
        icon={CircleX}
        busy={busy}
        onConfirm={() => void change('finish')}
        onKeep={() => setEnding(false)}
      >
        <div role="alert" className={LIVE}>{error}</div>
        <p className="leading-normal">מי שעוד לא קיבל לא יקבל את ההודעה מהשליחה הזאת. {alreadyGotText(send)}</p>
      </ConfirmStep>
    );
  }

  return (
    <>
      <Steps at={4} hasProblem={Reason !== ByHand} />
      <Reason
        send={send}
        goOn={(label, isMain = true) => (
          <>
            <div role="alert" className={LIVE}>{error}</div>
            <button type="button" disabled={busy} onClick={() => void change('resume')} className={isMain ? PRIMARY : SECOND}>
              <Play aria-hidden className="h-5 w-5" />
              {label}
            </button>
          </>
        )}
      />
      <Sheet>
        <Row
          lead={<CircleX aria-hidden className="h-[22px] w-[22px] shrink-0" />}
          title={finishEarlyText(left)}
          more="מתאים כשההודעה כבר לא רלוונטית, למשל מבצע שנגמר"
          onClick={() => setEnding(true)}
        />
      </Sheet>
    </>
  );
}
