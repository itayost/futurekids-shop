import Link from 'next/link';
import { CircleAlert } from 'lucide-react';
import type { SaveState } from '@/lib/admin/draft-engine';
import { problemsTitle } from '@/lib/admin/message-editor';
import { MESSAGES_PATH } from '@/lib/admin/path';
import { LIVE, SECOND } from '../../styles';

// What came of the last try to send it to Meta.
export type Outcome = { kind: 'refused'; text: string } | { kind: 'unclear' } | null;

interface Props {
  saveState: SaveState;
  outcome: Outcome;
  problemCount: number;
  onKeep: () => void;
  onKeepAsNew: () => void;
}

// The one place that says what went wrong, the most pressing first. The empty
// box stays, so that a screen reader hears the text when it comes.
export function EditorAlert({ saveState, outcome, problemCount, onKeep, onKeepAsNew }: Props) {
  const content = () => {
    if (saveState === 'gone') {
      return {
        text: 'ההודעה הזאת כבר נשלחה לאישור, נמחקה, או השתנתה במסך אחר. מה שכתבת כאן לא נשמר בה.',
        way: (
          <button type="button" onClick={onKeepAsNew} className={SECOND}>
            לשמור כהודעה חדשה
          </button>
        ),
      };
    }
    if (saveState === 'failed') {
      return {
        text: 'מה שכתבת לא נשמר. כדאי לבדוק את האינטרנט.',
        way: (
          <button type="button" onClick={onKeep} className={SECOND}>
            לנסות שוב
          </button>
        ),
      };
    }
    if (outcome?.kind === 'unclear') {
      return {
        text: 'לא ברור אם ההודעה הגיעה ל-Meta. זה מתברר תוך כמה דקות, ברשימת ההודעות. עד אז לא שולחים אותה שוב.',
        way: (
          <Link href={MESSAGES_PATH} className={SECOND}>
            לרשימת ההודעות
          </Link>
        ),
      };
    }
    if (outcome?.kind === 'refused') return { text: outcome.text };
    return problemCount > 0 ? { text: problemsTitle(problemCount) } : null;
  };

  const shown = content();
  return (
    <div role="alert" className={LIVE}>
      {shown && (
        <div className="flex flex-col items-start gap-3 rounded-xl border-2 border-brick bg-brick-wash px-3.5 py-3">
          <p className="flex items-start gap-2.5 font-bold leading-normal text-ink-strong">
            <CircleAlert aria-hidden className="h-[22px] w-[22px] shrink-0 text-brick" />
            <span className="min-w-0 break-words">{shown.text}</span>
          </p>
          {shown.way}
        </div>
      )}
    </div>
  );
}
