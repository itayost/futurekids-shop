'use client';

import { useState } from 'react';
import { CircleCheck, X } from 'lucide-react';
import { ordersCount } from '@/lib/admin/orders-text';
import { ERROR } from '../styles';
import { useOrders, type Notice } from './OrdersProvider';
import { useAction } from './useAction';

const backText = (count: number) => `${ordersCount(count)} ${count === 1 ? 'חזרה' : 'חזרו'} לרשימת השליחה`;

// What just happened, with the way back. It stays in view while the list
// scrolls, until it is closed, undone or replaced.
export function NoticeBar() {
  const { notice, setNotice, changeStatus, setView } = useOrders();
  const { busy, failed, run } = useAction();
  // A failed undo is reported only under the notice it belongs to.
  const [tried, setTried] = useState<Notice | null>(null);

  const undo = (ids: string[]) => {
    setTried(notice);
    return run(async () => {
      const back = await changeStatus(ids, 'PAID', 'SHIPPED');
      setNotice({ text: back.length > 0 ? backText(back.length) : 'אין מה לבטל, ההזמנות כבר לא מסומנות כנשלחו' });
      setView({ query: '', filter: 'ready' });
    });
  };

  const undoIds = notice?.undoIds ?? [];
  return (
    <div className={`sticky top-3 z-30 flex flex-col gap-2 ${notice ? '' : 'hidden'}`}>
      <div role="status" className="flex min-h-[60px] items-center gap-2.5 rounded-xl bg-ink-strong py-2 pe-2 ps-3.5 text-white">
        {notice && (
          <>
            <CircleCheck aria-hidden className="h-[22px] w-[22px] shrink-0 text-green-300" />
            <span className="flex-1 font-bold leading-snug">{notice.text}</span>
            {undoIds.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => undo(undoIds)}
                className="min-h-11 whitespace-nowrap px-1.5 font-black text-sun underline underline-offset-4 disabled:opacity-60"
              >
                {undoIds.length > 1 ? 'לבטל לכולן' : 'לבטל'}
              </button>
            )}
            <button
              type="button"
              aria-label="לסגור את ההודעה"
              onClick={() => setNotice(null)}
              className="flex h-11 w-11 shrink-0 items-center justify-center"
            >
              <X aria-hidden className="h-5 w-5" />
            </button>
          </>
        )}
      </div>
      {failed && tried === notice && (
        <p role="alert" className={ERROR}>
          הביטול לא הצליח, ההזמנות עדיין מסומנות כנשלחו. כדאי לנסות שוב.
        </p>
      )}
    </div>
  );
}
