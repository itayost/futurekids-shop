'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut, Store } from 'lucide-react';
import { isFocusedPath } from '@/lib/admin/path';
import { AdminMenu } from './AdminMenu';
import { areaOf } from './areas';
import { TEXT } from './styles';

// On a phone: the name of the area and the two ways out. On a computer: the
// logo and the menu join them, and the name stays for screen readers only.
export function AdminHeader({ onSignOut }: { onSignOut: () => void }) {
  const pathname = usePathname();
  const { label } = areaOf(pathname);
  const isFocused = isFocusedPath(pathname);
  const title = 'text-[26px] font-black leading-tight text-ink-strong';

  return (
    <header className={`border-b-4 border-ink bg-white ${isFocused ? 'hidden md:block' : ''}`}>
      <div className="mx-auto flex max-w-[1180px] items-center gap-6 px-4 py-2 md:px-6 md:py-3">
        <Link href="/admin" className="hidden shrink-0 md:block">
          <Image src="/logo.png" alt="KidCode, ניהול" width={100} height={25} className="h-auto w-[100px]" />
        </Link>
        {/* A focused screen has a heading of its own. */}
        {!isFocused && <h1 className={`${title} md:sr-only`}>{label}</h1>}
        <AdminMenu place="top" />
        <div className="ms-auto flex items-center gap-4">
          <Link href="/" className={TEXT}>
            <Store aria-hidden className="hidden h-[18px] w-[18px] md:block" />
            לאתר
          </Link>
          <button type="button" onClick={onSignOut} className={TEXT}>
            <LogOut aria-hidden className="hidden h-[18px] w-[18px] md:block" />
            יציאה
          </button>
        </div>
      </div>
    </header>
  );
}
