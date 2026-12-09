import type { Metadata } from 'next';
import { describeError } from '@/lib/cart-sequence/redact';
import { restoreItemsForToken } from '@/lib/cart-sequence/restore';
import type { CartItem } from '@/types';
import RestoreCart from './RestoreCart';

export const metadata: Metadata = { robots: { index: false, follow: false } };

// The result depends on the database and on the time.
export const dynamic = 'force-dynamic';

export default async function RestorePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  let items: CartItem[] | null = null;
  try {
    items = await restoreItemsForToken(token, new Date());
  } catch (err) {
    // The customer still reaches checkout with their stored cart.
    console.error('[restore] lookup failed:', describeError(err));
  }

  return <RestoreCart items={items ?? []} />;
}
