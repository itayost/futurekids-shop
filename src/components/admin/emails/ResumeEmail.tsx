'use client';

import { useState } from 'react';
import { postResume } from '@/lib/admin/emails-api';
import { SECOND } from '../styles';
import { useEmails } from './EmailsProvider';

const FAILED = 'שגיאה, כדאי לנסות שוב.';
const UNCLEAR = 'לא ברור אם ההמשך עבד. כדאי לרענן את העמוד ולבדוק.';

// The button that takes a stopped send up again. A refusal takes its place.
// `onResumed` runs once the list is loaded again, for a screen with more to load.
export function ResumeEmail({ id, onResumed }: { id: number; onResumed?: () => Promise<void> }) {
  const { reload, guarded } = useEmails();
  const [isWorking, setIsWorking] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const go = async () => {
    setIsWorking(true);
    try {
      const result = await guarded(postResume(id));
      if ('kind' in result) setSaid(result.kind === 'refused' ? result.text : UNCLEAR);
      else await Promise.all([reload(), onResumed?.()]);
    } catch {
      setSaid(FAILED);
    } finally {
      setIsWorking(false);
    }
  };

  if (said !== null) {
    return (
      <p role="alert" className="break-words text-sm font-bold leading-snug text-brick">
        {said}
      </p>
    );
  }
  return (
    <button type="button" onClick={() => void go()} disabled={isWorking} className={SECOND}>
      להמשיך
    </button>
  );
}
