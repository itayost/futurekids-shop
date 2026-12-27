'use client';

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { formatMoney, formatWhen, itemsText, statusLabel } from '@/lib/admin/orders-text';
import { orderPath } from '@/lib/admin/path';
import { LoadState } from '../orders/LoadState';
import { OlderState } from '../orders/OlderState';
import { useOlderOrders, useOrders } from '../orders/OrdersProvider';
import { SHEET } from '../styles';

// Every order that was made with this email, paid or not.
export function PersonOrders({ email }: { email: string }) {
  const { orders, now } = useOrders();
  const older = useOlderOrders(true);
  const theirs = orders?.filter((order) => order.email?.trim().toLowerCase() === email);

  return (
    <section aria-labelledby="person-orders" className="flex flex-col gap-2.5">
      <h2 id="person-orders" className="text-lg font-black text-ink-strong">
        הזמנות
      </h2>
      {!theirs && <LoadState />}
      {theirs && <OlderState state={older} />}
      {theirs?.length === 0 && older === 'ready' && <p className="text-[15px]">עוד אין הזמנות עם המייל הזה.</p>}
      {theirs && theirs.length > 0 && (
        <ul className={SHEET}>
          {theirs.map((order) => (
            <li key={order.id}>
              <Link href={orderPath(order.id)} className="flex min-h-[60px] items-center gap-3 px-3.5 py-3 hover:bg-yellow-100">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="line-clamp-2 font-bold leading-snug text-ink-strong">{itemsText(order.items)}</span>
                  <span className="text-sm leading-normal text-quiet">
                    {[formatWhen(order.created_at, now, 'never'), statusLabel(order, now)].join(', ')}
                  </span>
                </span>
                <span className="shrink-0 text-[17px] font-black text-ink-strong">{formatMoney(order.total)}</span>
                <ChevronLeft aria-hidden className="h-5 w-5 shrink-0 text-quiet" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
