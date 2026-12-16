import type { EmailListRow, EmailResults } from '@/lib/email-campaigns/types';
import { formatWhen } from './orders-text';

export const emailName = ({ name }: Pick<EmailListRow, 'name'>) => name.trim() || 'מייל בלי שם';

export const audienceLine = (count: number) => (count === 1 ? 'חבר מועדון אחד יקבל מייל' : `${count} חברי מועדון יקבלו מייל`);

export interface EmailGroups {
  open: EmailListRow[];
  drafts: EmailListRow[];
  sent: EmailListRow[];
}

export function groupEmails(rows: readonly EmailListRow[]): EmailGroups {
  return {
    open: rows.filter(({ status }) => status === 'sending' || status === 'paused'),
    drafts: rows.filter(({ status }) => status === 'draft'),
    sent: rows.filter(({ status }) => status === 'done'),
  };
}

// An open campaign started in the other mode never finishes: the sender only
// takes up campaigns of the mode it runs in.
export const isOtherMode = (row: Pick<EmailListRow, 'dryRun'>, dryRun: boolean) => row.dryRun !== dryRun;

export const OTHER_MODE_LINE = 'השליחה התחילה במצב אחר ולא תמשיך. אפשר לעצור אותה במסך המייל.';
const PAUSED_FALLBACK = 'השליחה נעצרה';

/** How many a send reached: those sent, less those that bounced. The list and the result screen say the same. */
export const reachedOf = ({ sent, bounced }: { sent: number; bounced: number }) => Math.max(0, sent - bounced);

/** What the list says under an email's name. Without batchSize, nothing about time left. */
export function listLine(row: EmailListRow, now: Date, batchSize?: number): string {
  switch (row.status) {
    case 'draft':
      return `נשמר ${formatWhen(row.updatedAt, now, 'never')}. עוד לא נשלח לאף אחד`;
    case 'sending':
      if (row.dryRun) return `תרגול: ${row.handled} מתוך ${row.total}. שום מייל לא יצא`;
      return batchSize && row.total > row.handled
        ? `יצא ל-${row.handled} מתוך ${row.total}. ${timeLeftText(row.total - row.handled, batchSize)}`
        : `יצא ל-${row.handled} מתוך ${row.total}`;
    case 'paused':
      return row.note.trim() || PAUSED_FALLBACK;
    case 'done': {
      const when = formatWhen(row.finishedAt ?? row.startedAt, now, 'never');
      return row.dryRun ? `תרגול, ${when}. שום מייל לא יצא` : `${when}. הגיע ל-${reachedOf(row)}, ו-${row.clicked} לחצו על הכפתור`;
    }
  }
}

// One batch leaves each minute.
export const sendMinutes = (people: number, batchSize: number) => Math.max(1, Math.ceil(people / batchSize));

export const minutesText = (minutes: number) => (minutes === 1 ? 'דקה' : `${minutes} דקות`);

/** How long a send of this many people takes, as the send screen says it. */
export const durationText = (people: number, batchSize: number) => `בערך ${minutesText(sendMinutes(people, batchSize))}`;

/** What the list and the result screen say about how much is left of a send. */
export const timeLeftText = (left: number, batchSize: number) => {
  const minutes = sendMinutes(left, batchSize);
  return minutes === 1 ? 'נגמר בעוד כדקה' : `נגמר בעוד כ-${minutes} דקות`;
};

export const OTHER_MODE_HERE = 'השליחה התחילה במצב אחר ולא תמשיך. אפשר לעצור אותה כאן.';

const AUDIENCE_NAMES = { all: 'כל חברי המועדון', non_buyers: 'מי שעוד לא קנה' } as const;
export const audienceName = (audience: keyof typeof AUDIENCE_NAMES) => AUDIENCE_NAMES[audience];

export interface ResultRow {
  name: string;
  note?: string;
  value: number;
  // The number of the one thing she acts on.
  isAccent?: boolean;
}

/** How many of the people a send went through, whatever became of each. */
export const handledOf = ({ sent, dryRun, failed, unknown, skipped, cancelled }: EmailResults) =>
  sent + dryRun + failed + unknown + skipped + cancelled;

/** The rows of a result, from the mockup's own numbers. */
export function resultRows(results: EmailResults): ResultRow[] {
  const reached = reachedOf(results);
  const per100 = reached > 0 ? Math.round((results.clicked / reached) * 100) : null;
  const rows: ResultRow[] = [
    { name: 'הגיע', note: `מתוך ${results.sent} ששלחנו`, value: reached },
    { name: 'לחצו על הכפתור', note: per100 === null ? undefined : `${per100} מכל 100 שקיבלו`, value: results.clicked, isAccent: true },
    { name: 'לא הגיע', note: 'כתובת שגויה או תיבה סגורה. לא נשלח אליהן שוב', value: results.bounced + results.failed },
    { name: 'הסירו את עצמם', note: 'לא יקבלו יותר מיילים וגם לא וואטסאפ', value: results.removed },
  ];
  if (results.unknown > 0) rows.push({ name: 'לא ברור אם הגיע', note: 'לא יישלח שוב אוטומטית', value: results.unknown });
  return rows;
}
