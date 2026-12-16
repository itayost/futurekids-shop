import { Bell, CircleAlert, CircleCheck, Hourglass, Send, Users, type LucideIcon } from 'lucide-react';
import type { RemindersPayload } from '@/lib/cart-sequence/admin-types';
import { CLUB_WHATSAPP_PATH, messagePath, REMINDERS_PATH } from '@/lib/admin/path';
import { peopleCount } from '@/lib/admin/people-text';
import { groupMessages, stageOf, type SendingState, type Stage } from '@/lib/admin/whatsapp';
import { listLine, messageName, refusalText } from '@/lib/admin/whatsapp-text';
import type { CampaignsPayload, ConnectionPayload, MarketingMessage } from '@/lib/wa-marketing/types';
import { Row, Sheet } from './Row';
import { Section } from './Section';

const Lead = ({ icon: Icon, color = 'text-ink' }: { icon: LucideIcon; color?: string }) => (
  <Icon aria-hidden className={`h-[22px] w-[22px] shrink-0 ${color}`} />
);

const LEADS: Partial<Record<Stage, React.ReactNode>> = {
  checking: <Lead icon={Hourglass} color="text-waiting" />,
  unclear: <Lead icon={Hourglass} color="text-waiting" />,
  ready: <Lead icon={CircleCheck} color="text-done" />,
  sending: <Lead icon={Send} color="text-done" />,
};

const TITLES: Partial<Record<Stage, (name: string) => string>> = {
  ready: (name) => `"${name}" מוכנה`,
  checking: (name) => `"${name}" בבדיקה`,
  unclear: (name) => `"${name}" בבדיקה`,
  sending: (name) => `"${name}" בשליחה`,
  stopped: (name) => `השליחה של "${name}" נעצרה`,
};

function remindersText({ mode, stats }: RemindersPayload): string {
  if (mode === 'off') return 'עוד לא פועלות';
  if (mode === 'practice') return 'במצב תרגול: אף אחד לא מקבל';
  return `עובדות לבד. ${stats.sent === 0 ? 'עוד לא נשלחו' : `${stats.sent} נשלחו ב-30 הימים האחרונים`}`;
}

function ConnectionRow({ connection, dailyCap }: { connection: ConnectionPayload; dailyCap: number }) {
  if (connection.state !== 'connected') {
    return (
      <Row
        lead={<Lead icon={CircleAlert} color="text-brick" />}
        title="המספר לא מחובר לוואטסאפ כרגע"
        more={
          <>
            אי אפשר לשלוח עד שזה יסתדר. כדאי לכתוב לאיתי.
            {connection.state === 'error' && <span className="block break-words">{connection.reason}</span>}
          </>
        }
      />
    );
  }
  const limit = Math.min(dailyCap, connection.account.dailyLimit ?? dailyCap);
  return (
    <Row
      lead={<Lead icon={CircleCheck} color="text-done" />}
      title="המספר מחובר לוואטסאפ"
      more={`אפשר לשלוח עד ${limit} הודעות ביממה`}
    />
  );
}

interface Props {
  state: SendingState | null;
  server: Omit<CampaignsPayload, 'campaigns'> | null;
  // The message the card above is about.
  shown: MarketingMessage | null;
  // Each is null while it loads, or when it did not load.
  connection: ConnectionPayload | null;
  reminders: RemindersPayload | null;
  now: Date;
}

export function NowList({ state, server, shown, connection, reminders, now }: Props) {
  const messageRows = () => {
    if (!state) return null;
    const { waiting, sending, checking } = groupMessages(state);
    return [...waiting, ...sending, ...checking]
      .filter(({ id }) => id !== shown?.id)
      .map((message) => {
        const stage = stageOf(message, state);
        const name = messageName(message);
        const isRefused = stage === 'rejected' || stage === 'unavailable';
        return (
          <Row
            key={message.id}
            lead={LEADS[stage] ?? <Lead icon={CircleAlert} color="text-brick" />}
            title={TITLES[stage]?.(name) ?? `"${name}" צריכה תיקון`}
            more={isRefused ? refusalText(message) : listLine(message, state, now)}
            href={messagePath(message.id)}
          />
        );
      });
  };

  return (
    <Section title="מה קורה עכשיו">
      <Sheet>
        {server && (
          <Row
            lead={<Lead icon={Users} />}
            title={`${peopleCount(server.listSize)} ${server.listSize === 1 ? 'רשום' : 'רשומים'} לוואטסאפ`}
            more="כל מי שהצטרף למועדון והשאיר נייד"
            href={CLUB_WHATSAPP_PATH}
          />
        )}
        {messageRows()}
        <Row
          lead={<Lead icon={Bell} />}
          title="תזכורות על הזמנה שלא הושלמה"
          more={reminders && remindersText(reminders)}
          href={REMINDERS_PATH}
        />
        {server && connection && <ConnectionRow connection={connection} dailyCap={server.dailyCap} />}
      </Sheet>
    </Section>
  );
}
