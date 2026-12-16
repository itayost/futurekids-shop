'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { removeDraft } from '@/lib/admin/emails-api';
import { EMAILS_PATH } from '@/lib/admin/path';
import { ConfirmStep } from '../ConfirmStep';
import { ERROR, TEXT } from '../styles';
import { useAction } from '../useAction';
import { useIsHere } from '../useIsHere';
import { useEmails } from './EmailsProvider';

const UNCLEAR = 'לא ברור אם הטיוטה נמחקה. כדאי לבדוק ברשימת המיילים.';

// Deletes an email that never went out, after a question.
export function RemoveEmailDraft({ id, onRemoved }: { id: number; onRemoved: () => void }) {
  const { guarded, reload } = useEmails();
  const { busy, failed, run } = useAction();
  const [isAsking, setAsking] = useState(false);
  // The server's own words about why it stays.
  const [said, setSaid] = useState<string | null>(null);
  const isHere = useIsHere();
  const router = useRouter();

  const remove = () =>
    run(async () => {
      const result = await guarded(removeDraft(id));
      if ('kind' in result) {
        setSaid(result.kind === 'refused' ? result.text : UNCLEAR);
        setAsking(false);
        return reload();
      }
      onRemoved();
      await reload();
      if (isHere.current) router.push(EMAILS_PATH);
    });

  if (!isAsking) {
    return (
      <div className="flex flex-col items-center gap-2">
        {said !== null && (
          <p role="alert" className={ERROR}>
            {said}
          </p>
        )}
        <button type="button" onClick={() => setAsking(true)} className={TEXT}>
          <Trash2 aria-hidden className="h-[18px] w-[18px]" />
          למחוק טיוטה
        </button>
      </div>
    );
  }

  return (
    <ConfirmStep
      title="למחוק את הטיוטה?"
      confirmLabel="למחוק"
      keepLabel="להשאיר"
      icon={Trash2}
      busy={busy}
      onConfirm={remove}
      onKeep={() => setAsking(false)}
    >
      {failed && (
        <p role="alert" className={ERROR}>
          הטיוטה לא נמחקה. אפשר לנסות שוב.
        </p>
      )}
      <p className="leading-normal">אי אפשר להחזיר אחרי שמוחקים.</p>
    </ConfirmStep>
  );
}
