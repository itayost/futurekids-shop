import { Ban, CircleAlert, CircleCheck, Hourglass, type LucideIcon } from 'lucide-react';
import type { AdminOrder, OrderStatus as Status } from '@/lib/admin/orders';
import { statusLabel } from '@/lib/admin/orders-text';
import { classifyOrderShipping } from '@/lib/preorder';

const LOOKS: Record<Status, { icon: LucideIcon; color: string }> = {
  PENDING: { icon: CircleAlert, color: 'text-quiet' },
  PAID: { icon: Hourglass, color: 'text-waiting' },
  SHIPPED: { icon: CircleCheck, color: 'text-done' },
  DELIVERED: { icon: CircleCheck, color: 'text-done' },
  CANCELLED: { icon: Ban, color: 'text-brick' },
};

export function OrderStatus({ order, now }: { order: Pick<AdminOrder, 'status' | 'shipped_at'>; now: Date }) {
  const { icon: Icon, color } = LOOKS[order.status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-bold leading-snug ${color}`}>
      <Icon aria-hidden className="h-4 w-4 shrink-0" strokeWidth={2.5} />
      {statusLabel(order, now)}
    </span>
  );
}

// An order with a pre-order book ships whole, once the book is out. The tag
// keeps the part that is in stock from being packed early.
export function PreorderTag({ order }: { order: Pick<AdminOrder, 'items'> }) {
  const shipping = classifyOrderShipping(order.items.map((item) => item.productId));
  if (shipping === 'regular') return null;
  return (
    <span className="inline-block rounded-md bg-amber-100 px-2 py-0.5 text-sm font-bold text-waiting">
      {shipping === 'mixed' ? 'רכישה מוקדמת + מלאי, נשלח יחד' : 'רכישה מוקדמת'}
    </span>
  );
}
