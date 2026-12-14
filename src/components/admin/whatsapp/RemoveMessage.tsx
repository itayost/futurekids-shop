'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { MESSAGES_PATH } from '@/lib/admin/path';
import { removeMessage } from '@/lib/admin/whatsapp-api';
import { ConfirmStep } from '../ConfirmStep';
import { ERROR, TEXT } from '../styles';
import { useAction } from '../useAction';
import { useWhatsapp } from './WhatsappProvider';

interface Props {
  id: number;
  // "הטיוטה" or "ההודעה".
  what: string;
  onRemoved?: () => void;
}

// Deletes a message that never went out, after a question.
export function RemoveMessage({ id, what, onRemoved }: Props) {
  const { guarded, hideMessage, reload, setNotice } = useWhatsapp();
  const { busy, failed, run } = useAction();
  const [isAsking, setAsking] = useState(false);
  const [wasSent, setWasSent] = useState(false);
  const router = useRouter();

  const remove = () =>
    run(async () => {
      if (!(await guarded(removeMessage(id)))) {
        setWasSent(true);
        setAsking(false);
        return reload();
      }
      onRemoved?.();
      hideMessage(id);
      setNotice(`${what} נמחקה`);
      router.push(MESSAGES_PATH);
    });

  if (!isAsking) {
    return (
      <div className="flex flex-col items-center gap-2">
        {wasSent && <p className={ERROR}>{what} כבר נשלחה, אז אי אפשר למחוק אותה.</p>}
        <button type="button" onClick={() => setAsking(true)} className={TEXT}>
          <Trash2 aria-hidden className="h-[18px] w-[18px]" />
          למחוק את {what}
        </button>
      </div>
    );
  }

  return (
    <ConfirmStep
      title={`למחוק את ${what}?`}
      confirmLabel="למחוק"
      keepLabel="להשאיר"
      icon={Trash2}
      busy={busy}
      onConfirm={remove}
      onKeep={() => setAsking(false)}
    >
      {failed && (
        <p role="alert" className={ERROR}>
          {what} לא נמחקה. אפשר לנסות שוב.
        </p>
      )}
      <p className="leading-normal">אי אפשר להחזיר אחרי שמוחקים.</p>
    </ConfirmStep>
  );
}
