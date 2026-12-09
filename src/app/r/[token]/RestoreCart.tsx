'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useCart } from '@/components/CartProvider';
import type { CartItem } from '@/types';

// Waits for the provider to load the stored cart (its effect runs after a
// child's), then swaps in the reminder's cart once and moves on to checkout.
export default function RestoreCart({ items }: { items: CartItem[] }) {
  const { isLoaded, replaceCart } = useCart();
  const router = useRouter();
  const handled = useRef(false);

  useEffect(() => {
    if (!isLoaded || handled.current) return;
    handled.current = true;
    if (items.length > 0) replaceCart(items);
    router.replace('/checkout');
  }, [isLoaded, items, replaceCart, router]);

  return (
    <main className="min-h-[50vh] flex items-center justify-center px-4">
      <p role="status" className="text-xl font-bold text-[#545454]">
        מחזירים אותך לסל הקניות...
      </p>
    </main>
  );
}
