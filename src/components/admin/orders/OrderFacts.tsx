import { orderNumber, type AdminOrder } from '@/lib/admin/orders';
import { displayPhone, formatMoney, formatWhen, placeText } from '@/lib/admin/orders-text';
import { Facts, Ltr } from '../Facts';

const WAYS: Record<string, string> = { delivery: 'משלוח עד הבית', 'pickup-point': 'נקודת חלוקה' };

function shippingLine({ shipping_method, shipping_cost }: AdminOrder): string {
  const way = WAYS[shipping_method ?? ''] ?? 'בלי דרך משלוח';
  const cost = shipping_cost === null ? '' : Number(shipping_cost) > 0 ? formatMoney(shipping_cost) : 'חינם';
  return [way, cost].filter(Boolean).join(', ');
}

export function OrderFacts({ order, now }: { order: AdminOrder; now: Date }) {
  return (
    <Facts
      facts={[
        { name: 'לאן', value: placeText(order), more: shippingLine(order) },
        { name: 'נייד', value: order.phone && <Ltr>{displayPhone(order.phone)}</Ltr> },
        { name: 'מייל', value: order.email && <Ltr>{order.email}</Ltr> },
        { name: 'הוזמנה', value: formatWhen(order.created_at, now, 'always') },
        { name: 'מספר', value: <Ltr>{orderNumber(order)}</Ltr> },
      ]}
    />
  );
}
