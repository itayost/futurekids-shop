'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { Send } from 'lucide-react';
import { MESSAGES_PATH } from '@/lib/admin/path';
import { reachedBy, sendDays } from '@/lib/admin/whatsapp';
import { isWhatsAppQuietHours } from '@/lib/quiet-hours';
import { durationText, firstLine, messageName, toPeople } from '@/lib/admin/whatsapp-text';
import { Facts, type Fact } from '../../Facts';
import { FormField } from '../../FormField';
import { CARD, PRIMARY, TEXT } from '../../styles';
import type { MessageView } from '../MessageScreen';
import { Steps } from '../Steps';
import { Thumb } from '../Thumb';

interface Props extends MessageView {
  // How many people it reaches.
  count: number;
  busy: boolean;
  onSend: () => void;
}

const QUIET_TEXT = 'בלילה, מ-21:00 עד 08:00, ובשבת השליחה מחכה לבד';

function whenFact({ quiet, capLeft }: MessageView['server']): Fact {
  const start = () => {
    if (quiet) return 'מתחילים כשייגמרו שעות השקט';
    return capLeft === 0 ? 'מתחילים כשיתפנה מקום במכסה של היממה' : 'מתחילים עכשיו';
  };
  return { name: 'מתי', value: start(), more: QUIET_TEXT };
}

const MINUTE_MS = 60 * 1000;

// Everyone gets it today: it is a real send, the day has room for all of them,
// and it ends before the quiet hours begin.
function isAllToday({ server, count, now }: Props): boolean {
  if (server.dryRun || server.quiet || sendDays(count, server) > 1) return false;
  const end = now.getTime() + Math.ceil(count / server.sendsPerMinute) * MINUTE_MS;
  return !isWhatsAppQuietHours(new Date(end));
}

function factsOf(props: Props): Fact[] {
  const { message, state, server, count } = props;
  const reached = reachedBy(message.id, state);
  const reachedText = reached === 1 ? 'מי שכבר קיבל לא יקבל שוב' : `${reached} האנשים שכבר קיבלו לא יקבלו שוב`;
  return [
    reached > 0
      ? { name: 'למי', value: 'רק מי שעוד לא קיבל את ההודעה', more: reachedText }
      : { name: 'למי', value: 'כל מי שרשום לוואטסאפ', more: 'מי שהוסר לא יקבל' },
    whenFact(server),
    {
      name: 'כמה זמן',
      value: durationText(count, server),
      more: `עד ${server.dailyCap} הודעות ביממה${isAllToday(props) ? ', אז כולם יקבלו היום' : ''}`,
    },
  ];
}

// The last question before everyone gets it. The number is never filled in
// for her, so a send is always meant. Another count or mode asks from the start
// (the key of this form).
export function SendConfirm(props: Props) {
  const { message, server, count, busy, onSend } = props;
  const [typed, setTyped] = useState('');
  const [isWrong, setWrong] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const to = toPeople(count);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (typed.trim() === String(count)) return onSend();
    setWrong(true);
    input.current?.focus();
  };

  return (
    <>
      <Steps at={4} />
      <h2 className="text-[26px] font-black leading-tight text-ink-strong">
        {server.dryRun ? `לתרגל שליחה ${to}?` : `לשלוח ${to}?`}
      </h2>
      <Facts
        lead={
          <div className="flex items-center gap-3 border-b border-rule px-3.5 py-3">
            <Thumb message={message} />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="break-words font-bold leading-snug text-ink-strong">{messageName(message)}</span>
              <span className="line-clamp-2 break-words text-sm leading-normal text-quiet">{firstLine(message)}</span>
            </div>
          </div>
        }
        facts={factsOf(props)}
      />
      <form onSubmit={submit} noValidate className={`${CARD} flex flex-col gap-3.5 p-[18px]`}>
        <p className="font-bold leading-normal text-ink-strong">
          {server.dryRun ? 'זה תרגול. אף אחד לא יקבל כלום.' : 'שליחה אמיתית. הודעה שיצאה אי אפשר להחזיר.'}
        </p>
        <FormField
          ref={input}
          label={`כדי לאשר, כותבים כאן ${count}`}
          value={typed}
          onChange={(value) => {
            setTyped(value);
            setWrong(false);
          }}
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          hint="כך לא שולחים בטעות."
          error={isWrong ? `כדי לאשר צריך לכתוב ${count}.` : undefined}
        />
        <button type="submit" disabled={busy} className={PRIMARY}>
          <Send aria-hidden className="h-5 w-5" />
          {busy ? 'מתחיל...' : server.dryRun ? 'להתחיל את התרגול' : `לשלוח ${to}`}
        </button>
      </form>
      <div className="flex justify-center">
        <Link href={MESSAGES_PATH} className={TEXT}>
          עוד לא, לחזור להודעות
        </Link>
      </div>
    </>
  );
}
