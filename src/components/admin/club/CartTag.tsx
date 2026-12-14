import { ShoppingCart } from 'lucide-react';
import type { Person } from '@/lib/admin/people';
import { cartText } from '@/lib/admin/people-text';

export function CartTag({ cart }: { cart: Person['cart'] }) {
  if (!cart) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-waiting">
      <ShoppingCart aria-hidden className="h-4 w-4 shrink-0" strokeWidth={2.5} />
      {cartText(cart)}
    </span>
  );
}
