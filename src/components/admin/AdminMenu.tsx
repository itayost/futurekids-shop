'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ordersCount } from '@/lib/admin/orders-text';
import { EMAILS_PATH, ORDERS_PATH, WHATSAPP_PATH } from '@/lib/admin/path';
import { messagesWaiting } from '@/lib/admin/whatsapp-text';
import { AREAS, areaOf, type Area } from './areas';
import { useAttention } from './AttentionProvider';
import { useOrders } from './orders/OrdersProvider';

interface Mark {
  shown: string;
  // What it stands for: a screen reader hears this and not the number.
  meaning: string;
  isAlarm?: boolean;
}

function MenuMark({ mark: { shown, meaning, isAlarm }, className }: { mark: Mark; className: string }) {
  return (
    <>
      <span
        aria-hidden
        className={`inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[13px] font-black text-white ${isAlarm ? 'bg-brick' : 'bg-marker-pink-deep'} ${className}`}
      >
        {shown}
      </span>
      <span className="sr-only">{meaning}</span>
    </>
  );
}

const PLACES = {
  bottom: {
    nav: 'fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t-4 border-ink bg-white pb-[env(safe-area-inset-bottom)] md:hidden',
    link: 'relative flex min-h-16 flex-col items-center justify-center gap-1 px-0.5 pb-2 pt-1.5 text-sm leading-tight',
    icon: 'h-6 w-6',
    badge: 'absolute start-[calc(50%+6px)] top-1',
  },
  top: {
    nav: 'hidden items-center gap-1 md:flex',
    link: 'flex min-h-[46px] items-center gap-2 rounded-[10px] px-3.5 text-[17px]',
    icon: 'h-5 w-5',
    badge: '',
  },
} as const;

export function AdminMenu({ place }: { place: keyof typeof PLACES }) {
  const open = areaOf(usePathname());
  const { queue } = useOrders();
  const { attention, emailStopped } = useAttention();
  const look = PLACES[place];

  const markOf = (href: string): Mark | null => {
    const ready = queue?.readyCount ?? 0;
    if (href === ORDERS_PATH && ready > 0) return { shown: String(ready), meaning: `${ordersCount(ready)} לשליחה` };
    if (href === EMAILS_PATH && emailStopped) return { shown: '!', meaning: 'שליחת המייל נעצרה', isAlarm: true };
    if (href !== WHATSAPP_PATH) return null;
    if (attention.stopped) return { shown: '!', meaning: 'השליחה נעצרה', isAlarm: true };
    return attention.waiting > 0 ? { shown: String(attention.waiting), meaning: messagesWaiting(attention.waiting) } : null;
  };

  const item = ({ href, label, icon: Icon }: Area) => {
    const isOpen = href === open.href;
    const mark = markOf(href);
    return (
      <Link
        key={href}
        href={href}
        aria-current={isOpen ? 'page' : undefined}
        className={`${look.link} ${isOpen ? 'bg-pink-wash font-black text-ink-strong' : 'font-bold text-quiet hover:bg-yellow-50 hover:text-ink-strong'}`}
      >
        <Icon aria-hidden className={`${look.icon} ${isOpen ? 'text-marker-pink-deep' : ''}`} />
        <span>{label}</span>
        {mark && <MenuMark mark={mark} className={look.badge} />}
      </Link>
    );
  };

  return (
    <nav aria-label="ניהול" className={look.nav}>
      {AREAS.map(item)}
    </nav>
  );
}
