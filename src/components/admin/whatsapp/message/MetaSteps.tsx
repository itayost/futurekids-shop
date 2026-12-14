'use client';

import Link from 'next/link';
import { Pencil, RotateCw } from 'lucide-react';
import { editMessagePath, messagePath } from '@/lib/admin/path';
import { fixOf } from '@/lib/admin/whatsapp';
import { refusalText } from '@/lib/admin/whatsapp-text';
import type { MarketingMessage } from '@/lib/wa-marketing/types';
import { PRIMARY, SECOND } from '../../styles';
import { useAction } from '../../useAction';
import { Steps } from '../Steps';
import { useWhatsapp } from '../WhatsappProvider';
import { StepCard } from './StepCard';

// What a message's page says until Meta approves it.

export function DraftStep({ message }: { message: MarketingMessage }) {
  return (
    <>
      <Steps at={1} />
      <StepCard tone="draft" status="טיוטה" title="ההודעה עוד לא נשלחה לאישור">
        <Link href={editMessagePath(message.id)} className={PRIMARY}>
          <Pencil aria-hidden className="h-5 w-5" />
          להמשיך לכתוב
        </Link>
      </StepCard>
    </>
  );
}

export function CheckingStep() {
  return (
    <>
      <Steps at={2} />
      <StepCard tone="waiting" status="בבדיקה של Meta" title="עכשיו מחכים לאישור">
        <p className="leading-normal">
          Meta בודקת כל הודעה לפני שהיא יוצאת. בדרך כלל זה לוקח עד יממה. אפשר לסגור את העמוד ולחזור אחר כך.
        </p>
      </StepCard>
    </>
  );
}

export function UnclearStep() {
  const { reload } = useWhatsapp();
  const { busy, run } = useAction();
  return (
    <>
      <Steps at={2} />
      <StepCard tone="waiting" status="מחכים לתשובה" title="לא ברור אם ההודעה הגיעה ל-Meta">
        <p className="leading-normal">זה מתברר לבד תוך כמה דקות. עד אז אי אפשר לשנות אותה, כדי שלא תישלח פעמיים.</p>
        <button type="button" disabled={busy} onClick={() => void run(reload)} className={SECOND}>
          <RotateCw aria-hidden className="h-5 w-5" />
          לבדוק שוב
        </button>
      </StepCard>
    </>
  );
}

const REFUSED = {
  rejected: {
    status: 'Meta דחתה את ההודעה',
    help: 'מה בדרך כלל עוזר: פחות סימני קריאה, בלי אותיות מודגשות, ומשפט אחד שמסביר מה מקבלים.',
  },
  unavailable: {
    status: 'Meta הפסיקה לאפשר את ההודעה',
    help: 'מה בדרך כלל עוזר: טקסט שברור ממנו מה מקבלים ולמה ההודעה הגיעה, ופחות הודעות באותו חודש.',
  },
} as const;

// The way on from a message Meta does not allow: to its fix, if there is one.
function wayToFix(message: MarketingMessage, messages: MarketingMessage[]) {
  const fix = fixOf(message, messages);
  if (!fix) return { href: editMessagePath(message.id), label: 'לתקן ולשלוח שוב' };
  if (fix.status === 'draft') return { href: editMessagePath(fix.id), label: 'להמשיך לתקן' };
  return { href: messagePath(fix.id), label: 'להודעה המתוקנת' };
}

interface RefusedProps {
  message: MarketingMessage;
  kind: keyof typeof REFUSED;
  messages: MarketingMessage[];
}

export function RefusedStep({ message, kind, messages }: RefusedProps) {
  const way = wayToFix(message, messages);
  const { status, help } = REFUSED[kind];
  return (
    <>
      <Steps at={2} hasProblem />
      <StepCard tone="bad" status={status} title={refusalText(message)}>
        <p className="leading-normal">{help}</p>
        <Link href={way.href} className={PRIMARY}>
          <Pencil aria-hidden className="h-5 w-5" />
          {way.label}
        </Link>
      </StepCard>
    </>
  );
}
