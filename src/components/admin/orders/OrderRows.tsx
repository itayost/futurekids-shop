'use client';

import Link from 'next/link';
import { ChevronLeft, MapPin, Truck } from 'lucide-react';
import { customerName, type AdminOrder } from '@/lib/admin/orders';
import { formatMoney, formatWhen, itemsText, shippingText } from '@/lib/admin/orders-text';
import { orderPath } from '@/lib/admin/path';
import { SHEET } from '../styles';
import { OrderStatus, PreorderTag } from './OrderStatus';

interface Props {
  orders: AdminOrder[];
  now: Date;
  // In a list of mixed states, every row says where it stands.
  showStatus: boolean;
}

function Row({ order, now, showStatus }: { order: AdminOrder } & Omit<Props, 'orders'>) {
  const Icon = order.shipping_method === 'pickup-point' ? MapPin : Truck;
  return (
    <Link href={orderPath(order.id)} className="flex min-h-[60px] items-center gap-3 px-3.5 py-3 hover:bg-yellow-100">
      <Icon aria-hidden className="h-[22px] w-[22px] shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span className="font-bold leading-snug text-ink-strong">{customerName(order)}</span>
        {showStatus && <OrderStatus order={order} now={now} />}
        <PreorderTag order={order} />
        <span className="line-clamp-2 text-sm leading-normal text-quiet">{itemsText(order.items)}</span>
        <span className="text-sm leading-normal text-quiet">{shippingText(order)}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5">
        <span className="text-[17px] font-black text-ink-strong">{formatMoney(order.total)}</span>
        <span className="text-sm text-quiet">{formatWhen(order.created_at, now)}</span>
      </span>
      <ChevronLeft aria-hidden className="h-5 w-5 shrink-0 text-quiet" />
    </Link>
  );
}

export function OrderRows({ orders, ...rest }: Props) {
  return (
    <ul aria-label="הזמנות" className={`${SHEET} md:hidden`}>
      {orders.map((order) => (
        <li key={order.id}>
          <Row order={order} {...rest} />
        </li>
      ))}
    </ul>
  );
}
