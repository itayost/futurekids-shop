'use client';

import { useState } from 'react';
import { Ltr } from '@/components/admin/Facts';
import { LoadNotice } from '@/components/admin/LoadNotice';
import { CARD, SHEET, TEXT } from '@/components/admin/styles';
import { useLoaded } from '@/components/admin/useLoaded';
import { Section } from '@/components/admin/whatsapp/Section';
import { StatusLine, type Tone } from '@/components/admin/whatsapp/StatusLine';
import { displayPhone, formatWhen } from '@/lib/admin/orders-text';
import { personName } from '@/lib/admin/people-text';
import { fetchReminders } from '@/lib/admin/whatsapp-api';
import { remindersSummary, reminderText } from '@/lib/admin/whatsapp-text';
import type { RemindersPayload, SequenceRow } from '@/lib/cart-sequence/admin-types';

const PAGE_SIZE = 10;

const MODES: Record<RemindersPayload['mode'], { tone: Tone; status: string; more?: string }> = {
  on: { tone: 'good', status: 'עובדות לבד' },
  practice: { tone: 'waiting', status: 'מצב תרגול', more: 'עכשיו רק רושמים כאן מה היה נשלח. אף אחד לא מקבל כלום.' },
  off: { tone: 'over', status: 'לא פועלות', more: 'כדי להפעיל אותן, כותבים לאיתי.' },
};

function Reminder({ row, now }: { row: SequenceRow; now: Date }) {
  const { text, tone } = reminderText(row, now);
  return (
    <li className="flex min-h-[60px] items-center gap-3 px-3.5 py-[11px]">
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span className="font-bold leading-snug text-ink-strong">{personName({ name: row.firstName })}</span>
        <StatusLine tone={tone}>{text}</StatusLine>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 text-sm leading-normal text-quiet">
        <span>{formatWhen(row.createdAt, now)}</span>
        <Ltr>{displayPhone(row.phone)}</Ltr>
      </span>
    </li>
  );
}

export default function RemindersPage() {
  const { data, now, loadFailed, reload } = useLoaded(fetchReminders);
  const [shown, setShown] = useState(PAGE_SIZE);
  const mode = data && MODES[data.mode];

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0 md:pt-7">
      <LoadNotice what="התזכורות" isLoaded={data !== null} failed={loadFailed} onRetry={() => void reload()} />
      {data && mode && (
        <>
          <section className={`${CARD} flex flex-col items-start gap-3 p-[18px]`}>
            <StatusLine tone={mode.tone}>{mode.status}</StatusLine>
            <h2 className="text-xl font-black leading-tight text-ink-strong">תזכורת אחת, 15 דקות אחרי</h2>
            <p className="leading-normal">
              מי שמילא פרטים ועצר לפני התשלום מקבל הודעה אחת עם קישור לסל שלו. מי ששילם או ביקש הסרה לא מקבל.
            </p>
            {mode.more && <p className="font-bold leading-normal text-ink-strong">{mode.more}</p>}
          </section>
          <Section title="ב-30 הימים האחרונים">
            <p className="text-[15px] leading-normal">{remindersSummary(data.stats)}</p>
            {data.sequences.length > 0 && (
              <ul className={SHEET}>
                {data.sequences.slice(0, shown).map((row) => (
                  <Reminder key={row.id} row={row} now={now} />
                ))}
              </ul>
            )}
          </Section>
          {data.sequences.length > shown && (
            <button type="button" onClick={() => setShown(shown + PAGE_SIZE)} className={`${TEXT} self-center`}>
              להציג עוד
            </button>
          )}
        </>
      )}
    </div>
  );
}
