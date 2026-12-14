'use client';

import Link from 'next/link';
import { CircleCheck, Package, Truck } from 'lucide-react';
import type { ShippingQueue } from '@/lib/admin/orders';
import { ordersCount, queueText } from '@/lib/admin/orders-text';
import { CARD, PRIMARY, TEXT } from '../styles';

const total = (queue: ShippingQueue, type: 'delivery' | 'pickup-point') =>
  queue.fresh[type].length + queue.inFiles[type].length;

function Held({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <p className="text-[15px] leading-normal">
      {count === 1 ? 'עוד הזמנה אחת מחכה' : `עוד ${count} הזמנות מחכות`} לספר ברכישה מוקדמת.
    </p>
  );
}

interface Props {
  queue: ShippingQueue;
  // Orders were marked as sent a moment ago.
  justSent: boolean;
}

// The day's first question: is there anything to send?
export function ReadyCard({ queue, justSent }: Props) {
  const { readyCount, held } = queue;

  if (readyCount === 0) {
    return (
      <section className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2.5 text-lg font-black text-ink-strong">
          <CircleCheck aria-hidden className="h-6 w-6 shrink-0 text-done" />
          אין הזמנות שמחכות לשליחה
        </h2>
        {justSent && <p className="text-[15px] leading-normal">סימון בטעות? נכנסים להזמנה ומחזירים רק אותה.</p>}
        <Held count={held.length} />
        {held.length > 0 && (
          <Link href="/admin/ship" className={`${TEXT} self-start`}>
            להכין אותן בכל זאת
          </Link>
        )}
      </section>
    );
  }

  const where = queueText({ delivery: total(queue, 'delivery'), 'pickup-point': total(queue, 'pickup-point'), other: queue.other.length });
  return (
    <section className={`${CARD} flex flex-col gap-4 p-[18px] md:flex-row md:items-center md:justify-between md:gap-8 md:px-6 md:py-5`}>
      <div className="flex flex-col gap-1.5 md:gap-0.5">
        <h2 className="flex items-center gap-2.5 text-[22px] font-black leading-tight text-ink-strong md:text-[26px]">
          <Package aria-hidden className="h-8 w-8 shrink-0 text-marker-pink-deep" />
          {ordersCount(readyCount)} לשליחה
        </h2>
        <p className="leading-normal md:ps-[42px]">{where}</p>
        <div className="md:ps-[42px]">
          <Held count={held.length} />
        </div>
      </div>
      <Link href="/admin/ship" className={PRIMARY}>
        <Truck aria-hidden className="h-5 w-5" />
        להכין למשלוח
      </Link>
    </section>
  );
}
