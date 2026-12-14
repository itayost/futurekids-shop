'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FilesStep } from '@/components/admin/orders/FilesStep';
import { LoadState } from '@/components/admin/orders/LoadState';
import { MarkStep } from '@/components/admin/orders/MarkStep';
import { useOrders } from '@/components/admin/orders/OrdersProvider';
import { ShipStep } from '@/components/admin/orders/ShipStep';
import { PageHeader } from '@/components/admin/PageHeader';
import { customerName, shippingQueue, type AdminOrder } from '@/lib/admin/orders';
import { ordersCount } from '@/lib/admin/orders-text';
import { orderPath } from '@/lib/admin/path';

const BACK = { href: '/admin', label: 'להזמנות' };

// Orders no file can hold. They are marked one by one.
function NoFile({ orders }: { orders: AdminOrder[] }) {
  if (orders.length === 0) return null;
  return (
    <section className="flex flex-col gap-1 text-[15px] leading-normal">
      <p>
        {orders.length === 1
          ? 'להזמנה הזאת אין דרך משלוח, ולכן היא לא נכנסת לקבצים. מסמנים מתוך ההזמנה:'
          : 'להזמנות האלה אין דרך משלוח, ולכן הן לא נכנסות לקבצים. מסמנים מתוך כל הזמנה:'}
      </p>
      <ul className="flex flex-wrap gap-x-4">
        {orders.map((order) => (
          <li key={order.id}>
            <Link href={orderPath(order.id)} className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">
              {customerName(order)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ShipPage() {
  const { orders, setNotice } = useOrders();
  const [includePreorders, setIncludePreorders] = useState(false);
  const queue = useMemo(() => orders && shippingQueue(orders, { includePreorders }), [orders, includePreorders]);

  // What the list announced belongs to the list.
  useEffect(() => setNotice(null), [setNotice]);

  if (!queue) {
    return (
      <>
        <PageHeader title="הכנה למשלוח" back={BACK} />
        <div className="mx-auto max-w-2xl px-4 pt-5 md:px-0">
          <LoadState />
        </div>
      </>
    );
  }

  const hasFiles = queue.filesAt !== null;
  const { readyCount, held, other } = queue;
  return (
    <>
      <PageHeader title={readyCount === 0 ? 'אין הזמנות שמחכות לשליחה' : `${ordersCount(readyCount)} לשליחה`} back={BACK} />
      <div className="mx-auto flex max-w-2xl flex-col gap-[26px] px-4 pt-5 md:px-0">
        <LoadState />
        {held.length > 0 && (
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={includePreorders}
              onChange={(event) => setIncludePreorders(event.target.checked)}
              className="h-6 w-6 shrink-0 accent-marker-pink-deep"
            />
            <span>
              <span className="font-bold text-ink-strong">לכלול הזמנות רכישה מוקדמת ({held.length})</span>
              <span className="block text-sm leading-normal text-quiet">רק אם הספר כבר אצלך. כל הזמנה נשלחת בחבילה אחת.</span>
            </span>
          </label>
        )}
        {readyCount > other.length && (
          <ol className="flex flex-col gap-[26px]">
            <FilesStep queue={queue} includePreorders={includePreorders} />
            <ShipStep number={2} title="להעלות אותם באתר של צ'יטה" state={hasFiles ? 'now' : 'later'}>
              <p className={`text-[15px] leading-normal ${hasFiles ? '' : 'text-quiet'}`}>הקבצים מוכנים לקליטה, לא צריך לשנות בהם כלום.</p>
            </ShipStep>
            <MarkStep queue={queue} />
          </ol>
        )}
        <NoFile orders={other} />
        {readyCount === 0 && held.length === 0 && <p className="leading-normal">הזמנה חדשה ששולמה תופיע כאן.</p>}
      </div>
    </>
  );
}
