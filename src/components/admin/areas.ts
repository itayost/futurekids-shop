import { Mail, MessageCircle, Package, Ticket, Users, type LucideIcon } from 'lucide-react';
import { CLUB_PATH, COUPONS_PATH, EMAILS_PATH, ORDERS_PATH, WHATSAPP_PATH } from '@/lib/admin/path';

export interface Area {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const AREAS: readonly Area[] = [
  { href: ORDERS_PATH, label: 'הזמנות', icon: Package },
  { href: CLUB_PATH, label: 'מועדון', icon: Users },
  { href: COUPONS_PATH, label: 'קופונים', icon: Ticket },
  { href: WHATSAPP_PATH, label: 'וואטסאפ', icon: MessageCircle },
  { href: EMAILS_PATH, label: 'מיילים', icon: Mail },
];

const [ORDERS, ...OTHERS] = AREAS;

// Every path that belongs to no other area is part of the orders.
export const areaOf = (pathname: string): Area =>
  OTHERS.find(({ href }) => pathname === href || pathname.startsWith(`${href}/`)) ?? ORDERS;
