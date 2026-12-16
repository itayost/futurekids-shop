import type { EmailListRow } from '@/lib/email-campaigns/types';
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

/** What the list says under an email's name. */
export function listLine(row: EmailListRow, now: Date): string {
  switch (row.status) {
    case 'draft':
      return `נשמר ${formatWhen(row.updatedAt, now, 'never')}. עוד לא נשלח לאף אחד`;
    case 'sending':
      return row.dryRun ? `תרגול: ${row.handled} מתוך ${row.total}. שום מייל לא יצא` : `יצא ל-${row.handled} מתוך ${row.total}`;
    case 'paused':
      return row.note.trim() || PAUSED_FALLBACK;
    case 'done': {
      const when = formatWhen(row.finishedAt ?? row.startedAt, now, 'never');
      return row.dryRun ? `תרגול, ${when}. שום מייל לא יצא` : `${when}. הגיע ל-${row.sent}, ו-${row.clicked} לחצו על הכפתור`;
    }
  }
}
