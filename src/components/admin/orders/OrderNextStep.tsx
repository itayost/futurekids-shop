'use client';

import { PackageCheck, Undo2 } from 'lucide-react';
import type { AdminOrder, OrderStatus as Status } from '@/lib/admin/orders';
import { formatMoney } from '@/lib/admin/orders-text';
import { CARD, PRIMARY, SECOND } from '../styles';
import { OrderStatus, PreorderTag } from './OrderStatus';

const NOTES: Partial<Record<Status, string>> = {
  PENDING: 'ההזמנה נפתחה, אבל לא נרשם עליה תשלום.',
  SHIPPED: 'סומנה בטעות? אפשר להחזיר אותה לרשימת השליחה בכל זמן.',
};

// The one step that usually follows each state.
export const NEXT_STEP: Partial<Record<Status, Status>> = { PAID: 'SHIPPED', SHIPPED: 'PAID' };

interface Props {
  order: AdminOrder;
  now: Date;
  busy: boolean;
  onChange: (status: Status) => void;
}

export function OrderNextStep({ order, now, busy, onChange }: Props) {
  const note = NOTES[order.status];
  return (
    <section aria-label="מצב ההזמנה" className={`${CARD} flex flex-col gap-2.5 p-[18px]`}>
      <div role="status">
        <OrderStatus order={order} now={now} />
      </div>
      <p className="text-[28px] font-black leading-tight text-ink-strong">{formatMoney(order.total)}</p>
      <div className="empty:hidden">
        <PreorderTag order={order} />
      </div>
      {note && <p className="text-[15px] leading-normal">{note}</p>}
      {order.status === 'PAID' && (
        <button type="button" disabled={busy} onClick={() => onChange('SHIPPED')} className={PRIMARY}>
          <PackageCheck aria-hidden className="h-5 w-5" />
          לסמן כנשלחה
        </button>
      )}
      {order.status === 'SHIPPED' && (
        <button type="button" disabled={busy} onClick={() => onChange('PAID')} className={SECOND}>
          <Undo2 aria-hidden className="h-5 w-5" />
          להחזיר לשליחה
        </button>
      )}
    </section>
  );
}
