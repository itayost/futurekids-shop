import { Mail, MessageCircle, Phone, type LucideIcon } from 'lucide-react';
import type { AdminOrder } from '@/lib/admin/orders';
import { contactLinks } from '@/lib/admin/orders-text';
import { SECOND } from '../styles';

interface Way {
  label: string;
  href: string | null;
  icon: LucideIcon;
  newTab?: boolean;
}

// Only the ways this customer can really be reached.
export function OrderContact({ order }: { order: Pick<AdminOrder, 'phone' | 'email'> }) {
  const { call, whatsapp, mail } = contactLinks(order);
  const ways: Way[] = [
    { label: 'שיחה', href: call, icon: Phone },
    { label: 'וואטסאפ', href: whatsapp, icon: MessageCircle, newTab: true },
    { label: 'מייל', href: mail, icon: Mail },
  ];

  return (
    <div role="group" aria-label="יצירת קשר" className="flex gap-2.5">
      {ways.map(
        ({ label, href, icon: Icon, newTab }) =>
          href && (
            <a
              key={label}
              href={href}
              {...(newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              className={`${SECOND} min-h-16 flex-1 flex-col gap-1 !px-1 text-[15px]`}
            >
              <Icon aria-hidden className="h-[22px] w-[22px]" />
              {label}
            </a>
          )
      )}
    </div>
  );
}
