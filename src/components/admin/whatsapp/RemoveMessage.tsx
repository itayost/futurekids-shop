'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { MESSAGES_PATH } from '@/lib/admin/path';
import { removeMessage } from '@/lib/admin/whatsapp-api';
import { ConfirmStep } from '../ConfirmStep';
import { ERROR, TEXT } from '../styles';
import { useAction } from '../useAction';
import { useIsHere } from '../useIsHere';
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
  const [mustStay, setMustStay] = useState(false);
  const isHere = useIsHere();
  const router = useRouter();

  const remove = () =>
    run(async () => {
      if (!(await guarded(removeMessage(id)))) {
        setMustStay(true);
        setAsking(false);
        return reload();
      }
      onRemoved?.();
      hideMessage(id);
      setNotice(`${what} נמחקה`);
      if (isHere.current) router.push(MESSAGES_PATH);
    });

  if (!isAsking) {
    return (
      <div className="flex flex-col items-center gap-2">
        {mustStay && (
          <p role="alert" className={ERROR}>
            אי אפשר למחוק את {what} עכשיו. אולי היא כבר נשלחה, או שנמחקה במסך אחר.
          </p>
        )}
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
