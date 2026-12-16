import { israelDay } from '@/lib/israel-time';
import type { ReminderStats, SequenceRow } from '@/lib/cart-sequence/admin-types';
import { toPreviewBody } from '@/lib/wa-marketing/compose';
import { MANUAL_PAUSE_NOTE, NOT_SENT_NOTE, PAYMENT_NOTE } from '@/lib/wa-marketing/message-notes';
import type { CampaignRow, CampaignsPayload, MarketingMessage } from '@/lib/wa-marketing/types';
import { formatWhen } from './orders-text';
import { peopleCount } from './people-text';
import { currentSend, reachedBy, sendDays, stageOf, type SendingState, type Waiting } from './whatsapp';

const DAY_MS = 24 * 60 * 60 * 1000;

export const messageName = ({ title }: Pick<MarketingMessage, 'title'>) => title.trim() || 'הודעה בלי שם';

export const toPeople = (count: number) => (count === 1 ? 'לאדם אחד' : `ל-${peopleCount(count)}`);

const peopleWait = (count: number) => `${peopleCount(count)} ${count === 1 ? 'מחכה' : 'מחכים'}`;

export const messagesWaiting = (count: number) => (count === 1 ? 'הודעה אחת שמחכה לך' : `${count} הודעות שמחכות לך`);

export const firstLine = ({ body }: Pick<MarketingMessage, 'body'>) => toPreviewBody(body.trim()).split('\n')[0];

/** Everyone a send has or had: those who wait, and whatever became of the others. */
export const sendSize = ({ counts }: Pick<CampaignRow, 'counts'>) =>
  Object.values(counts).reduce((sum, count) => sum + count, 0);

/** What the list says under a message's name. */
export function listLine(message: MarketingMessage, state: Omit<SendingState, 'messages'>, now: Date): string {
  const send = currentSend(message.id, state);
  switch (stageOf(message, state)) {
    case 'ready':
      return 'אושרה. אפשר לבדוק ולשלוח';
    case 'rejected':
      return 'Meta דחתה. צריך לתקן';
    case 'unavailable':
      return 'Meta הפסיקה לאפשר אותה. צריך לתקן';
    case 'checking':
      return `נשלחה לאישור ${formatWhen(message.updatedAt, now)}`;
    case 'unclear':
      return 'לא ברור אם הגיעה ל-Meta';
    case 'draft':
      return draftLine(message, now);
    case 'sending':
      return `בשליחה: ${gotIt(send!)} מתוך ${sendSize(send!)}`;
    case 'stopped':
      return `השליחה נעצרה. ${peopleWait(send!.counts.waiting)}`;
    case 'sent': {
      const when = formatWhen(send!.finishedAt ?? send!.createdAt, now, 'never');
      return send!.dryRun ? `תרגול, ${when}. לא יצאה ללקוחות` : `${when}, הגיעה ${toPeople(reachedBy(message.id, state))}`;
    }
  }
}

function draftLine({ statusNote, updatedAt }: MarketingMessage, now: Date): string {
  if (statusNote === NOT_SENT_NOTE) return 'לא הגיעה ל-Meta. אפשר לשלוח שוב';
  if (statusNote) return 'Meta לא קיבלה אותה. צריך לתקן';
  return `נשמרה ${formatWhen(updatedAt, now)}, עוד לא נשלחה לאישור`;
}

const gotIt = ({ counts }: CampaignRow) => counts.sent + counts.trial;

export function sendingTitle(send: CampaignRow): string {
  const part = `${gotIt(send)} מתוך ${sendSize(send)}`;
  return send.dryRun ? `תרגול: ${part}` : `${part} כבר קיבלו`;
}

const STOPPED: Record<string, string> = {
  [PAYMENT_NOTE]: 'Meta לא קיבלה את התשלום.',
  [MANUAL_PAUSE_NOTE]: 'עצרת את השליחה.',
};

export const stoppedReason = ({ note }: Pick<CampaignRow, 'note'>) => STOPPED[note] ?? note;

export function alreadyGotText({ dryRun, counts }: CampaignRow): string {
  if (dryRun) return 'זה תרגול: אף אחד לא קיבל.';
  if (counts.sent === 0) return 'עוד אף אחד לא קיבל.';
  return counts.sent === 1 ? 'אדם אחד כבר קיבל, ולא יקבל שוב.' : `${counts.sent} אנשים כבר קיבלו, והם לא יקבלו שוב.`;
}

// Meta's codes for a rejection.
const REJECTED: Record<string, string> = {
  ABUSIVE_CONTENT: 'התוכן נחשב פוגעני.',
  INCORRECT_CATEGORY: 'הקטגוריה לא מתאימה לתוכן.',
  INVALID_FORMAT: 'מבנה ההודעה לא תקין.',
  PROMOTIONAL: 'התוכן שיווקי מדי.',
  SCAM: 'ההודעה נראית כמו הונאה.',
  TAG_CONTENT_MISMATCH: 'השפה או הקטגוריה לא תואמות לתוכן.',
};

const UNAVAILABLE: Record<string, string> = {
  PAUSED: 'Meta השהתה אותה, בדרך כלל אחרי שאנשים סימנו אותה כלא רצויה.',
  DISABLED: 'Meta חסמה אותה, בדרך כלל אחרי שאנשים סימנו אותה כלא רצויה.',
};

/** Why Meta does not allow a message, as far as it said. */
export function refusalText({ status, statusNote: note }: Pick<MarketingMessage, 'status' | 'statusNote'>): string {
  if (status === 'unavailable') return UNAVAILABLE[note] ?? note;
  if (note === '' || note === 'NONE') return 'Meta לא אמרה למה.';
  return REJECTED[note] ?? `הסיבה ש-Meta נתנה: ${note}`;
}

const WAITING: Record<Waiting, string> = {
  quiet: 'עכשיו שעות שקט. השליחה תמשיך לבד כשהן ייגמרו.',
  cap: 'המכסה של היממה נגמרה. השליחה תמשיך לבד כשיתפנה מקום.',
  'practice-mode': 'האתר במצב תרגול, אז השליחה מחכה.',
};

/** Who is left in a send that goes by itself, and for how long. */
export function peopleLeftText(send: CampaignRow, speed: SendSpeed): string {
  const { waiting } = send.counts;
  if (waiting === 0) return 'כולם כבר עברו, עוד רגע זה מסתיים.';
  return `${waiting === 1 ? 'נשאר אדם אחד' : `נשארו ${waiting} אנשים`}, עוד ${durationText(waiting, speed)}.`;
}

/** The people a stopped send still has, as its heading. */
export const peopleStillWait = (count: number) => `${peopleCount(count)} עוד ${count === 1 ? 'מחכה' : 'מחכים'}`;

export const finishEarlyText = (left: number) =>
  left === 1 ? 'לסיים בלי לשלוח לאדם האחד שנשאר' : `לסיים בלי לשלוח ל-${left} שנשארו`;

/** People of a send who did not get it, by what became of them. */
export function othersOf({ counts }: CampaignRow): { title: string; rows: { count: number; title: string; text: string }[] } {
  const rows = [
    { count: counts.failed, title: 'לא הגיעה', text: 'למשל מספר שכבר לא פעיל' },
    { count: counts.unknown, title: 'לא ברור אם הגיעה', text: 'Meta לא ענתה. לא שולחים להם שוב, כדי שאף אחד לא יקבל פעמיים' },
    { count: counts.skipped, title: 'הסירו את עצמם בזמן השליחה', text: 'לא נשלח אליהם כלום' },
    { count: counts.cancelled, title: 'לא נשלח אליהם כלום', text: 'השליחה הסתיימה לפני שהגיע תורם' },
  ].filter(({ count }) => count > 0);
  const others = rows.reduce((sum, { count }) => sum + count, 0);
  return { title: others === 1 ? 'מה עם האדם הנוסף' : `מה עם ${others} האחרים`, rows };
}

export const waitingText = (reason: Waiting) => WAITING[reason];

type SendSpeed = Pick<CampaignsPayload, 'dailyCap' | 'capLeft' | 'sendsPerMinute'>;

const daysText = (days: number) => (days === 2 ? 'יומיים' : `${days} ימים`);

export function minutesText(people: number, sendsPerMinute: number): string {
  const minutes = Math.max(1, Math.ceil(people / sendsPerMinute));
  if (minutes === 1) return 'דקה';
  return minutes === 2 ? 'שתי דקות' : `${minutes} דקות`;
}

export function durationText(people: number, speed: SendSpeed): string {
  const days = sendDays(people, speed);
  return `בערך ${days > 1 ? daysText(days) : minutesText(people, speed.sendsPerMinute)}`;
}

export function charsLeftText(left: number): string {
  if (left === 0) return 'לא נשארו תווים';
  if (left > 0) return left === 1 ? 'נשאר תו אחד' : `נשארו ${left} תווים`;
  return left === -1 ? 'תו אחד יותר מדי' : `${-left} תווים יותר מדי`;
}

export type ReminderTone = 'waiting' | 'good' | 'over' | 'bad';

const hourOf = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: 'numeric', minute: '2-digit', hour12: false });

// Reminders wait a quarter of an hour, or for the morning.
function dueText(dueAt: string, now: Date): string {
  const due = new Date(dueAt);
  if (due <= now) return 'בדקות הקרובות';
  const isTomorrow = israelDay(due) === israelDay(new Date(now.getTime() + DAY_MS));
  return isTomorrow ? `מחר, ${hourOf.format(due)}` : formatWhen(dueAt, now, 'always');
}

/** What became of one reminder. */
export function reminderText(row: SequenceRow, now: Date): { text: string; tone: ReminderTone } {
  const sent = row.steps.find(({ status }) => status === 'sent');
  switch (row.status) {
    case 'active':
      return { text: `תישלח ${dueText(row.nextDueAt ?? row.createdAt, now)}`, tone: 'waiting' };
    case 'converted':
      return sent
        ? { text: 'נשלחה, וההזמנה הושלמה', tone: 'good' }
        : { text: 'ההזמנה הושלמה לפני התזכורת', tone: 'over' };
    case 'opted_out':
      return { text: 'הוסרו מהרשימה', tone: 'over' };
    case 'cancelled':
      return { text: 'בוטלה', tone: 'over' };
    case 'expired':
      return { text: 'לא נשלחה: עבר יותר מדי זמן', tone: 'over' };
    case 'failed':
      return { text: 'השליחה לא הצליחה', tone: 'bad' };
    case 'done':
      if (sent) return { text: `נשלחה ${formatWhen(sent.sentAt, now)}`, tone: 'over' };
      return row.steps.some(({ status }) => status === 'dry_run')
        ? { text: 'תרגול, לא יצאה', tone: 'over' }
        : { text: 'לא ברור אם הגיעה', tone: 'over' };
  }
}

export function remindersSummary({ sent, recovered }: ReminderStats): string {
  if (sent === 0) return 'עוד לא נשלחו תזכורות.';
  const reminders = sent === 1 ? 'תזכורת אחת נשלחה' : `${sent} תזכורות נשלחו`;
  if (recovered === 0) return `${reminders}.`;
  const orders = recovered === 1 ? 'הזמנה אחת הושלמה' : `${recovered} הזמנות הושלמו`;
  return `${reminders}, ${recovered === 1 ? `ו${orders}` : `ו-${orders}`} ${sent === 1 ? 'אחריה' : 'אחריהן'}.`;
}
