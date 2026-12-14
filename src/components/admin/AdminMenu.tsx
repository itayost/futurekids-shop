'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ordersCount } from '@/lib/admin/orders-text';
import { AREAS, areaOf, type Area } from './areas';
import { useOrders } from './orders/OrdersProvider';

// The number is for the eye; a screen reader hears what it counts.
function Waiting({ count, className }: { count: number; className: string }) {
  if (count === 0) return null;
  return (
    <>
      <span
        aria-hidden
        className={`inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-marker-pink-deep px-1.5 text-[13px] font-black text-white ${className}`}
      >
        {count}
      </span>
      <span className="sr-only">{ordersCount(count)} לשליחה</span>
    </>
  );
}

const PLACES = {
  bottom: {
    nav: 'fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t-4 border-ink bg-white pb-[env(safe-area-inset-bottom)] md:hidden',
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
  const look = PLACES[place];

  const item = ({ href, label, icon: Icon }: Area) => {
    const isOpen = href === open.href;
    return (
      <Link
        key={href}
        href={href}
        aria-current={isOpen ? 'page' : undefined}
        className={`${look.link} ${isOpen ? 'bg-pink-wash font-black text-ink-strong' : 'font-bold text-quiet hover:bg-yellow-50 hover:text-ink-strong'}`}
      >
        <Icon aria-hidden className={`${look.icon} ${isOpen ? 'text-marker-pink-deep' : ''}`} />
        <span>{label}</span>
        {href === '/admin' && <Waiting count={queue?.readyCount ?? 0} className={look.badge} />}
      </Link>
    );
  };

  return (
    <nav aria-label="ניהול" className={look.nav}>
      {AREAS.map(item)}
    </nav>
  );
}
