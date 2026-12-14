'use client';

import { usePathname } from 'next/navigation';
import { isAdminPath } from '@/lib/admin/path';

// The admin has its own frame, so the shop's bars, cart, popup and marketing
// tags stay off it.
export default function HideOnAdmin({ children }: { children: React.ReactNode }) {
  return isAdminPath(usePathname()) ? null : children;
}
