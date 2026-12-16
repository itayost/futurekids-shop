'use client';

import { useState } from 'react';
import { Pause } from 'lucide-react';
import { postStop } from '@/lib/admin/emails-api';
import { ConfirmStep } from '../ConfirmStep';
import { ERROR, SECOND } from '../styles';
import { useAction } from '../useAction';
import { useIsHere } from '../useIsHere';
import { useEmails } from './EmailsProvider';

const UNCLEAR = 'לא ברור אם השליחה נעצרה. כדאי לרענן את העמוד ולבדוק.';

// Ends a send that is going out or stopped, after a question: whoever has not
// had it yet will not get it, and there is no going on afterwards.
export function StopEmail({ id, onStopped }: { id: number; onStopped: () => Promise<void> }) {
  const { guarded, reload } = useEmails();
  const { busy, failed, run } = useAction();
  const isHere = useIsHere();
  const [isAsking, setAsking] = useState(false);
  // The server's own words about why it goes on.
  const [said, setSaid] = useState<string | null>(null);

  const stop = () =>
    run(async () => {
      const result = await guarded(postStop(id));
      if (isHere.current) {
        setAsking(false);
        setSaid('kind' in result ? (result.kind === 'refused' ? result.text : UNCLEAR) : null);
      }
      await Promise.all([onStopped(), reload()]);
    });

  if (isAsking) {
    return (
      <ConfirmStep
        title="לעצור את השליחה?"
        confirmLabel="לעצור"
        keepLabel="עוד לא"
        icon={Pause}
        busy={busy}
        onConfirm={() => void stop()}
        onKeep={() => setAsking(false)}
      >
        <p className="leading-normal">מי שכבר קיבל, קיבל. מי שעוד לא קיבל לא יקבל, ואי אפשר להמשיך אחרי העצירה.</p>
      </ConfirmStep>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div role="alert" className="empty:absolute">
        {(said !== null || failed) && <p className={ERROR}>{said ?? 'שגיאה, כדאי לנסות שוב.'}</p>}
      </div>
      <button type="button" onClick={() => setAsking(true)} className={SECOND}>
        <Pause aria-hidden className="h-5 w-5" />
        לעצור את השליחה
      </button>
    </div>
  );
}
