import { orderNumber, type AdminOrder } from '@/lib/admin/orders';
import { displayPhone, formatMoney, formatWhen, placeText } from '@/lib/admin/orders-text';
import { SHEET } from '../styles';

const WAYS: Record<string, string> = { delivery: 'משלוח עד הבית', 'pickup-point': 'נקודת חלוקה' };

function shippingLine({ shipping_method, shipping_cost }: AdminOrder): string {
  const way = WAYS[shipping_method ?? ''] ?? 'בלי דרך משלוח';
  const cost = shipping_cost === null ? '' : Number(shipping_cost) > 0 ? formatMoney(shipping_cost) : 'חינם';
  return [way, cost].filter(Boolean).join(', ');
}

// Numbers and addresses in Latin letters keep their own direction.
const ltr = (text: string) => (
  <span dir="ltr" className="break-all">
    {text}
  </span>
);

export function OrderFacts({ order, now }: { order: AdminOrder; now: Date }) {
  const facts = [
    { name: 'לאן', value: placeText(order), more: shippingLine(order) },
    { name: 'נייד', value: order.phone && ltr(displayPhone(order.phone)) },
    { name: 'מייל', value: order.email && ltr(order.email) },
    { name: 'הוזמנה', value: formatWhen(order.created_at, now, 'always') },
    { name: 'מספר', value: ltr(orderNumber(order)) },
  ].filter(({ value }) => value);

  return (
    <dl className={SHEET}>
      {facts.map(({ name, value, more }) => (
        <div key={name} className="flex gap-3 px-3.5 py-3">
          <dt className="w-20 shrink-0 text-[15px] text-quiet">{name}</dt>
          <dd className="min-w-0 font-bold leading-snug text-ink-strong">
            {value}
            {more && <span className="block pt-0.5 text-sm font-normal text-quiet">{more}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
