import { MessageCircle, Package, Ticket, Users, type LucideIcon } from 'lucide-react';
import { isFocusedPath } from '@/lib/admin/path';

export interface Area {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const AREAS: readonly Area[] = [
  { href: '/admin', label: 'הזמנות', icon: Package },
  { href: '/admin/members', label: 'מועדון', icon: Users },
  { href: '/admin/coupons', label: 'קופונים', icon: Ticket },
  { href: '/admin/whatsapp', label: 'וואטסאפ', icon: MessageCircle },
];

const [ORDERS, ...OTHERS] = AREAS;

// Every path that belongs to no other area is part of the orders.
export const areaOf = (pathname: string): Area =>
  OTHERS.find(({ href }) => pathname === href || pathname.startsWith(`${href}/`)) ?? ORDERS;

// The WhatsApp pages and the focused screens carry a heading of their own.
export const ownsHeading = (pathname: string) => isFocusedPath(pathname) || areaOf(pathname).href === '/admin/whatsapp';
