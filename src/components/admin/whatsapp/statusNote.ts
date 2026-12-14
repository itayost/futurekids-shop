import type { MessageStatus } from '@/lib/wa-marketing/types';

const REJECTED: Record<string, string> = {
  ABUSIVE_CONTENT: 'Meta דחתה: התוכן נחשב פוגעני.',
  INCORRECT_CATEGORY: 'Meta דחתה: הקטגוריה לא מתאימה לתוכן.',
  INVALID_FORMAT: 'Meta דחתה: מבנה ההודעה לא תקין.',
  PROMOTIONAL: 'Meta דחתה: התוכן שיווקי מדי.',
  SCAM: 'Meta דחתה: ההודעה נראית כמו הונאה.',
  TAG_CONTENT_MISMATCH: 'Meta דחתה: השפה או הקטגוריה לא תואמות לתוכן.',
};

const UNAVAILABLE: Record<string, string> = {
  PAUSED: 'Meta השהתה את ההודעה.',
  DISABLED: 'Meta השביתה את ההודעה.',
};

const NO_REASON = 'Meta דחתה את ההודעה בלי לציין סיבה.';

/** Meta's code in words, for display only: the stored note does not change. */
export function statusNoteText(status: MessageStatus, note: string): string {
  if (status === 'rejected') {
    if (note === '' || note === 'NONE') return NO_REASON;
    return REJECTED[note] ?? `Meta דחתה את ההודעה (${note}).`;
  }
  if (status === 'unavailable') return UNAVAILABLE[note] ?? note;
  return note;
}
