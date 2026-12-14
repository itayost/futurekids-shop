'use client';

import Link from 'next/link';
import { customerName, type AdminOrder } from '@/lib/admin/orders';
import { formatMoney, formatWhen, itemsText, shippingText } from '@/lib/admin/orders-text';
import { orderPath } from '@/lib/admin/path';
import { TEXT } from '../styles';
import { OrderStatus, PreorderTag } from './OrderStatus';

interface Props {
  orders: AdminOrder[];
  now: Date;
  showStatus: boolean;
  busy: boolean;
  onMarkSent: (order: AdminOrder) => void;
}

const CELL = 'px-4 py-3 text-start align-middle';

export function OrderTable({ orders, now, showStatus, busy, onMarkSent }: Props) {
  return (
    <div className="hidden overflow-hidden rounded-[14px] border-2 border-ink bg-white md:block">
      <table className="w-full border-collapse">
        <thead className="border-b-2 border-ink bg-field-fill text-sm font-bold text-ink">
          <tr>
            <th scope="col" className={`${CELL} w-[16%]`}>לקוח</th>
            <th scope="col" className={CELL}>מה הוזמן</th>
            <th scope="col" className={`${CELL} w-[19%]`}>משלוח</th>
            <th scope="col" className={`${CELL} w-[13%]`}>הוזמנה</th>
            <th scope="col" className={`${CELL} w-[9%]`}>סכום</th>
            <th scope="col" className={`${CELL} w-[17%]`}>
              <span className={showStatus ? '' : 'sr-only'}>{showStatus ? 'מצב' : 'פעולה'}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {orders.map((order) => (
            <tr key={order.id} className="hover:bg-yellow-50">
              <th scope="row" className={CELL}>
                <Link
                  href={orderPath(order.id)}
                  className="inline-flex min-h-9 items-center font-bold text-ink-strong underline underline-offset-4"
                >
                  {customerName(order)}
                </Link>
              </th>
              <td className={CELL}>
                <span className="flex flex-col items-start gap-1">
                  {itemsText(order.items)}
                  <PreorderTag order={order} />
                </span>
              </td>
              <td className={CELL}>{shippingText(order)}</td>
              <td className={`${CELL} whitespace-nowrap`}>{formatWhen(order.created_at, now)}</td>
              <td className={`${CELL} whitespace-nowrap font-black text-ink-strong`}>{formatMoney(order.total)}</td>
              <td className={CELL}>
                {showStatus ? (
                  <OrderStatus order={order} now={now} />
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onMarkSent(order)}
                    aria-label={`לסמן את ההזמנה של ${customerName(order)} כנשלחה`}
                    className={`${TEXT} whitespace-nowrap`}
                  >
                    לסמן כנשלחה
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
