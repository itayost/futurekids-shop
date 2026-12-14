'use client';

import { useState } from 'react';
import { ordersCount } from '@/lib/admin/orders-text';
import { ERROR } from '../styles';
import { Toast } from '../Toast';
import { useAction } from '../useAction';
import { useOrders, type Notice } from './OrdersProvider';

const backText = (count: number) => `${ordersCount(count)} ${count === 1 ? 'חזרה' : 'חזרו'} לרשימת השליחה`;

// What just happened to the orders, with the way back.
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
  const undoButton = undoIds.length > 0 && (
    <button
      type="button"
      disabled={busy}
      onClick={() => undo(undoIds)}
      className="min-h-11 whitespace-nowrap px-1.5 font-black text-sun underline underline-offset-4 disabled:opacity-60"
    >
      {undoIds.length > 1 ? 'לבטל לכולן' : 'לבטל'}
    </button>
  );

  return (
    <Toast text={notice?.text ?? null} onClose={() => setNotice(null)} action={undoButton}>
      {failed && tried === notice && (
        <p role="alert" className={ERROR}>
          הביטול לא הצליח, ההזמנות עדיין מסומנות כנשלחו. כדאי לנסות שוב.
        </p>
      )}
    </Toast>
  );
}
