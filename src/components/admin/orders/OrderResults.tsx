'use client';

import { useState } from 'react';
import { customerName, type AdminOrder } from '@/lib/admin/orders';
import { ERROR, TEXT } from '../styles';
import { OrderRows } from './OrderRows';
import { useOrders } from './OrdersProvider';
import { OrderTable } from './OrderTable';
import { useAction } from '../useAction';

const PAGE_SIZE = 50;

// The same orders twice: rows for a phone, a table for a computer.
export function OrderResults({ orders, showStatus }: { orders: AdminOrder[]; showStatus: boolean }) {
  const { now, changeStatus, setNotice } = useOrders();
  const { busy, failed, run } = useAction();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = orders.slice(0, limit);

  const markSent = (order: AdminOrder) =>
    run(async () => {
      const name = customerName(order);
      const [sent] = await changeStatus([order.id], 'SHIPPED', 'PAID');
      setNotice(
        sent
          ? { text: `ההזמנה של ${name} סומנה כנשלחה`, undoIds: [sent] }
          : { text: `ההזמנה של ${name} כבר לא חיכתה לשליחה. הרשימה עודכנה.` }
      );
    });

  return (
    <div className="flex flex-col gap-3">
      {failed && (
        <p role="alert" className={ERROR}>
          הסימון לא הצליח, ההזמנה עדיין מחכה לשליחה. כדאי לנסות שוב.
        </p>
      )}
      <OrderRows orders={shown} now={now} showStatus={showStatus} />
      <OrderTable orders={shown} now={now} showStatus={showStatus} busy={busy} onMarkSent={markSent} />
      {orders.length > limit && (
        <button type="button" onClick={() => setLimit(limit + PAGE_SIZE)} className={`${TEXT} self-center`}>
          להציג עוד
        </button>
      )}
    </div>
  );
}
