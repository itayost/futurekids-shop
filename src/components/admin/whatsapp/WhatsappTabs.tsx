'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MESSAGES_PATH, REMINDERS_PATH, WHATSAPP_PATH } from '@/lib/admin/path';

const TABS = [
  { href: WHATSAPP_PATH, label: 'מבט כללי' },
  { href: MESSAGES_PATH, label: 'הודעות' },
  { href: REMINDERS_PATH, label: 'תזכורות' },
];

// The bottom of the admin header: it covers the line the header ends with.
// The screens about one message go without it.
export function WhatsappTabs() {
  const pathname = usePathname();
  if (!TABS.some(({ href }) => href === pathname)) return null;

  return (
    <nav aria-label="וואטסאפ" className="relative -mt-1 border-b-4 border-ink bg-white">
      <div className="mx-auto grid max-w-[1180px] grid-cols-3 md:flex md:border-t md:border-rule md:px-6">
        {TABS.map(({ href, label }) => {
          const isOpen = href === pathname;
          return (
            <Link
              key={href}
              href={href}
              aria-current={isOpen ? 'page' : undefined}
              className={`flex min-h-12 items-center justify-center border-b-[5px] pt-[5px] text-[17px] md:px-[18px] ${
                isOpen
                  ? 'border-marker-pink-deep font-black text-ink-strong'
                  : 'border-transparent font-bold text-quiet hover:bg-yellow-50 hover:text-ink-strong'
              }`}
            >
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
