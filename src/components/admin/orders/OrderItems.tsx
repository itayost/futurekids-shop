import Image from 'next/image';
import { BookOpen } from 'lucide-react';
import type { AdminOrder, AdminOrderItem } from '@/lib/admin/orders';
import { copiesText, formatMoney } from '@/lib/admin/orders-text';
import { getProductById } from '@/lib/products';
import { SHEET } from '../styles';

function Cover({ productId }: { productId: string }) {
  const image = getProductById(productId)?.image;
  return (
    <span className="flex h-[60px] w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border-2 border-ink bg-field-fill">
      {image ? (
        <Image src={image} alt="" width={48} height={60} className="h-full w-full object-cover" />
      ) : (
        <BookOpen aria-hidden className="h-5 w-5 text-quiet" />
      )}
    </span>
  );
}

function Item({ item }: { item: AdminOrderItem }) {
  return (
    <li className="flex items-center gap-3 px-3.5 py-3">
      <Cover productId={item.productId} />
      <span className="min-w-0 flex-1">
        <span className="block font-bold leading-snug text-ink-strong">{item.productName}</span>
        <span className="text-sm text-quiet">{copiesText(item.quantity)}</span>
      </span>
      <span className="text-[17px] font-black text-ink-strong">{formatMoney(Number(item.price) * item.quantity)}</span>
    </li>
  );
}

// Minus and amount stay together in a right-to-left line.
const less = (amount: number | string) => <bdi dir="rtl">-{formatMoney(amount)}</bdi>;

// What stands between the items and the total, so the sum adds up on screen.
function billLines(order: AdminOrder) {
  const { bundle_discount, bundle_name, coupon_discount, coupon_code, shipping_cost } = order;
  return [
    Number(bundle_discount) > 0 && { name: bundle_name || 'הנחת חבילה', amount: less(bundle_discount!) },
    Number(coupon_discount) > 0 && { name: `קופון ${coupon_code ?? ''}`.trim(), amount: less(coupon_discount!) },
    Number(shipping_cost) > 0 && { name: 'משלוח', amount: formatMoney(shipping_cost) },
  ].filter((line) => line !== false);
}

export function OrderItems({ order }: { order: AdminOrder }) {
  const lines = billLines(order);
  const bill = [...lines, { name: 'סך הכול', amount: formatMoney(order.total) }];

  return (
    <section aria-labelledby="order-items" className="flex flex-col gap-2.5">
      <h2 id="order-items" className="text-lg font-black text-ink-strong">
        מה הוזמן
      </h2>
      <div className={SHEET}>
        <ul className="divide-y divide-rule">
          {order.items.map((item) => (
            <Item key={item.id} item={item} />
          ))}
          {order.items.length === 0 && <li className="px-3.5 py-3 text-[15px]">אין פריטים רשומים</li>}
        </ul>
        {(lines.length > 0 || order.items.length > 1) && (
          <dl className="px-3.5 py-2.5">
            {bill.map(({ name, amount }) => (
              <div key={name} className="flex justify-between gap-4 py-1 last:font-black last:text-ink-strong">
                <dt>{name}</dt>
                <dd>{amount}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}
