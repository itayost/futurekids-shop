'use client';

import Link from 'next/link';
import { Pencil, Send } from 'lucide-react';
import { formatWhen } from '@/lib/admin/orders-text';
import { NEW_MESSAGE_PATH, sendMessagePath } from '@/lib/admin/path';
import { peopleCount } from '@/lib/admin/people-text';
import { reachedBy } from '@/lib/admin/whatsapp';
import { othersOf, sendSize, toPeople } from '@/lib/admin/whatsapp-text';
import type { CampaignRow, MarketingMessage } from '@/lib/wa-marketing/types';
import { SECOND, TEXT } from '../../styles';
import type { MessageView } from '../MessageScreen';
import { Row, Sheet } from '../Row';
import { Section } from '../Section';
import { StepCard } from './StepCard';
import { useAudience } from './useAudience';

type Props = Pick<MessageView, 'message' | 'state' | 'now'> & { send: CampaignRow };

const endedText = ({ finishedAt, createdAt }: CampaignRow, now: Date) => {
  const when = formatWhen(finishedAt ?? createdAt, now, 'always');
  return `הסתיימה ${/^\d/.test(when) ? `ב-${when}` : when}`;
};

// Those who are on the list and did not get it yet.
function SendToOthers({ message }: { message: MarketingMessage }) {
  const { data: count } = useAudience(message.id);
  if (!count || message.status !== 'approved') return null;
  return (
    <div className="flex flex-col gap-2.5">
      <Link href={sendMessagePath(message.id)} className={SECOND}>
        <Send aria-hidden className="h-5 w-5" />
        {count === 1 ? 'לשלוח לאדם אחד שעוד לא קיבל' : `לשלוח ל-${count} שעוד לא קיבלו`}
      </Link>
      <p className="text-center text-sm leading-normal text-quiet">מי שכבר קיבל לא יקבל שוב.</p>
    </div>
  );
}

function Practised({ message, send, now }: Props) {
  return (
    <>
      <StepCard tone="over" status={endedText(send, now)} title="התרגול הסתיים">
        <p className="leading-normal">
          עברנו על {peopleCount(sendSize(send))} מהרשימה, ואף אחד לא קיבל כלום. שליחה אמיתית תיראה אותו דבר.
        </p>
      </StepCard>
      {message.status === 'approved' && (
        <Link href={sendMessagePath(message.id)} className={SECOND}>
          <Send aria-hidden className="h-5 w-5" />
          לתרגל שוב
        </Link>
      )}
    </>
  );
}

export function SentStep(props: Props) {
  const { message, send, state, now } = props;
  if (send.dryRun) return <Practised {...props} />;

  const reached = reachedBy(message.id, state);
  const size = sendSize(send);
  // An earlier send already reached others.
  const isAgain = reached !== send.counts.sent;
  const { title, rows } = othersOf(send);

  return (
    <>
      <StepCard
        tone="good"
        status={endedText(send, now)}
        title={reached === 0 ? 'ההודעה לא הגיעה לאף אחד' : `ההודעה הגיעה ${toPeople(reached)}`}
      >
        <p className="leading-normal">
          {isAgain ? `בשליחה האחרונה קיבלו ${send.counts.sent} מתוך ${size}.` : `מתוך ${size} שהיו ברשימה כשהתחלנו.`}
        </p>
        {send.settling && (
          <p className="text-sm leading-normal text-quiet">
            Meta עוד מעדכנת למי ההודעה לא הגיעה, אז המספרים יכולים להשתנות בדקות הקרובות.
          </p>
        )}
      </StepCard>
      {rows.length > 0 && (
        <Section title={title}>
          <Sheet>
            {rows.map(({ count, title: what, text }) => (
              <Row
                key={what}
                lead={<span className="w-11 shrink-0 text-center text-[22px] font-black text-ink-strong">{count}</span>}
                title={what}
                more={text}
              />
            ))}
          </Sheet>
        </Section>
      )}
      <SendToOthers message={message} />
      <div className="flex justify-center">
        <Link href={NEW_MESSAGE_PATH} className={TEXT}>
          <Pencil aria-hidden className="h-[18px] w-[18px]" />
          לכתוב הודעה חדשה
        </Link>
      </div>
    </>
  );
}
