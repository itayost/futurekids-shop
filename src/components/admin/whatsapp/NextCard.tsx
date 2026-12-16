import Link from 'next/link';
import { CircleAlert, Send, Smartphone } from 'lucide-react';
import { messagePath, sendMessagePath } from '@/lib/admin/path';
import { peopleCount } from '@/lib/admin/people-text';
import { currentSend, waitingFor, type SendingState, type Stage } from '@/lib/admin/whatsapp';
import { alreadyGotText, messageName, refusalText, sendingTitle, stoppedReason, waitingText } from '@/lib/admin/whatsapp-text';
import type { CampaignRow, CampaignsPayload, MarketingMessage } from '@/lib/wa-marketing/types';
import { ALARM_CARD, CARD, PRIMARY, TEXT } from '../styles';
import { Progress } from './Progress';
import { StatusLine, TONE_OF } from './StatusLine';
import { Steps } from './Steps';
import { Thumb } from './Thumb';

interface Props {
  message: MarketingMessage;
  stage: Stage;
  state: SendingState;
  server: Omit<CampaignsPayload, 'campaigns'>;
}

interface Content {
  status: string;
  title: string;
  text: string;
  button: string;
}

const stillWaiting = ({ counts }: CampaignRow, name: string) =>
  `${peopleCount(counts.waiting)} עוד ${counts.waiting === 1 ? 'לא קיבל' : 'לא קיבלו'} את "${name}"`;

function contentOf({ message, stage, server }: Props, send: CampaignRow | null): Content {
  const name = messageName(message);
  if (send && stage === 'stopped') {
    return {
      status: 'השליחה נעצרה באמצע',
      title: stillWaiting(send, name),
      text: `${stoppedReason(send)} ${alreadyGotText(send)}`,
      button: 'לראות מה עושים',
    };
  }
  if (send && stage === 'sending') {
    const reason = waitingFor(send, server);
    const progress = sendingTitle(send);
    return {
      status: 'בשליחה',
      title: send.dryRun ? progress.replace('תרגול', `תרגול של "${name}"`) : `${progress} את "${name}"`,
      text: reason ? waitingText(reason) : 'השליחה ממשיכה לבד, גם כשהעמוד סגור.',
      button: 'לראות את השליחה',
    };
  }
  if (stage === 'ready') {
    return {
      status: 'Meta אישרה',
      title: `ההודעה "${name}" מוכנה`,
      text: 'עוד לא נשלחה לאף אחד. קודם בודקים אותה בטלפון שלך, ואז שולחים לכולם.',
      button: 'להמשיך לבדיקה',
    };
  }
  return {
    status: stage === 'rejected' ? 'Meta דחתה' : 'Meta הפסיקה לאפשר',
    title: `ההודעה "${name}" צריכה תיקון`,
    text: refusalText(message),
    button: 'לראות מה לתקן',
  };
}

const ICONS = { stopped: CircleAlert, sending: Send, ready: Smartphone } as const;

// The one message that matters most now, and the next thing to do with it.
export function NextCard(props: Props) {
  const { message, stage, state } = props;
  const send = currentSend(message.id, state);
  const { status, title, text, button } = contentOf(props, send);
  const Icon = stage in ICONS ? ICONS[stage as keyof typeof ICONS] : CircleAlert;

  return (
    <section className={`${stage === 'stopped' ? ALARM_CARD : CARD} flex flex-col gap-3.5 p-[18px] md:p-[26px]`}>
      <div className="flex items-start gap-3.5 md:gap-[22px]">
        <Thumb message={message} size="large" />
        <div className="flex min-w-0 flex-col gap-1">
          <StatusLine tone={TONE_OF[stage]}>{status}</StatusLine>
          <h2 className="break-words text-[22px] font-black leading-tight text-ink-strong [text-wrap:balance] md:text-[28px]">{title}</h2>
          <p className="hidden leading-normal md:block md:text-lg">{text}</p>
        </div>
      </div>
      {stage === 'ready' && <Steps at={3} />}
      {send && stage === 'sending' && <Progress send={send} />}
      <p className="leading-normal md:hidden">{text}</p>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-6">
        <Link href={messagePath(message.id)} className={PRIMARY}>
          <Icon aria-hidden className="h-5 w-5" />
          {button}
        </Link>
        {stage === 'ready' && (
          <span className="hidden md:block">
            <Link href={sendMessagePath(message.id)} className={TEXT}>
              לדלג על הבדיקה
            </Link>
          </span>
        )}
      </div>
    </section>
  );
}
