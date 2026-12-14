import Link from 'next/link';
import { CircleCheck, Pencil } from 'lucide-react';
import { editMessagePath, NEW_MESSAGE_PATH } from '@/lib/admin/path';
import { peopleCount } from '@/lib/admin/people-text';
import type { ConnectionPayload, MarketingMessage } from '@/lib/wa-marketing/types';
import { CARD, PRIMARY } from '../styles';

type Progress = 'done' | 'now' | 'later';

const WORDS: Record<Progress, string> = { done: 'הושלם', now: 'עכשיו', later: 'בהמשך' };

function Sign({ progress }: { progress: Progress }) {
  if (progress === 'done') return <CircleCheck aria-hidden className="h-[26px] w-[26px] shrink-0 text-done" />;
  const look = progress === 'now' ? 'border-[3px] border-marker-pink-deep bg-pink-wash' : 'border-2 border-quiet';
  return <span aria-hidden className={`h-[26px] w-[26px] shrink-0 rounded-full ${look}`} />;
}

interface Props {
  // null while it loads.
  connection: ConnectionPayload | null;
  listSize: number;
  // A draft that was started.
  written: MarketingMessage | null;
  // A message Meta is looking at.
  checking: MarketingMessage | null;
}

// How the first message goes out, until one is ready.
export function FirstSteps({ connection, listSize, written, checking }: Props) {
  const steps: { title: string; more: string; progress: Progress }[] = [
    {
      title: 'המספר מחובר',
      more: 'הוואטסאפ של KidCode עובד עם האתר',
      progress: connection?.state === 'connected' ? 'done' : 'later',
    },
    {
      title: 'יש למי לשלוח',
      more: listSize === 0 ? 'מצטרפים בחלון ההרשמה באתר' : `${peopleCount(listSize)} ברשימה`,
      progress: listSize > 0 ? 'done' : 'later',
    },
    { title: 'כותבים הודעה', more: 'טקסט קצר, תמונה וכפתור לאתר', progress: checking ? 'done' : 'now' },
    { title: 'Meta מאשרת אותה', more: 'בדרך כלל תוך יממה', progress: checking ? 'now' : 'later' },
    { title: 'בודקים בטלפון ושולחים', more: 'קודם לטלפון שלך, ואז לרשימה', progress: 'later' },
  ];

  return (
    <section className={`${CARD} flex flex-col gap-[18px] p-[18px] md:p-[26px]`}>
      <h2 className="text-[22px] font-black leading-tight text-ink-strong">שולחים הודעה ראשונה</h2>
      <ol className="flex flex-col gap-3.5">
        {steps.map(({ title, more, progress }) => (
          <li key={title} aria-current={progress === 'now' ? 'step' : undefined} className="flex items-start gap-3">
            <Sign progress={progress} />
            <span className="sr-only">{WORDS[progress]}</span>
            <span className="flex flex-col gap-0.5">
              <span
                className={`text-[17px] leading-snug ${progress === 'now' ? 'font-black' : 'font-bold'} ${progress === 'later' ? 'text-quiet' : 'text-ink-strong'}`}
              >
                {title}
              </span>
              <span className="text-sm leading-normal text-quiet">{more}</span>
            </span>
          </li>
        ))}
      </ol>
      {checking ? (
        <p className="leading-normal">אין מה לעשות עכשיו. כשהתשובה של Meta תגיע, היא תחכה כאן.</p>
      ) : (
        <Link href={written ? editMessagePath(written.id) : NEW_MESSAGE_PATH} className={PRIMARY}>
          <Pencil aria-hidden className="h-5 w-5" />
          {written ? 'להמשיך לכתוב' : 'לכתוב הודעה'}
        </Link>
      )}
    </section>
  );
}
