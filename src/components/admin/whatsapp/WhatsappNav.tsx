import Link from 'next/link';

const TABS = [
  { href: '/admin/whatsapp', label: 'תזכורות' },
  { href: '/admin/whatsapp/subscribers', label: 'רשימת תפוצה' },
  { href: '/admin/whatsapp/messages', label: 'הודעות' },
  { href: '/admin/whatsapp/campaigns', label: 'קמפיינים' },
] as const;

/** The pages under the admin "וואטסאפ" link. `current` is the open tab's href. */
export function WhatsappNav({ current }: { current: string }) {
  return (
    <nav aria-label="וואטסאפ" className="flex flex-wrap gap-2 mb-6">
      {TABS.map((tab) => {
        const open = tab.href === current;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={open ? 'page' : undefined}
            className={`font-bold rounded-full px-4 py-1.5 border-2 border-[#545454] ${
              open ? 'bg-[#545454] text-white' : 'bg-white text-[#545454] hover:bg-amber-50'
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
