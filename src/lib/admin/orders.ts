import { classifyOrderShipping, type PreorderLookup } from '@/lib/preorder';

export type OrderStatus = 'PENDING' | 'PAID' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
export type ShippingType = 'delivery' | 'pickup-point';
export type OrderFilter = 'ready' | 'unpaid' | 'sent' | 'all';

export interface AdminOrderItem {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  price: number | string;
}

// An order as GET /api/orders answers it. Money can arrive as a string.
export interface AdminOrder {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  address: string;
  city: string;
  status: OrderStatus;
  total: number | string;
  created_at: string;
  paid_at: string | null;
  // When the order was marked as sent, and when it last went into a Chita file.
  shipped_at: string | null;
  exported_at: string | null;
  shipping_method: string | null;
  shipping_cost: number | string | null;
  pickup_point_code: string | null;
  pickup_point_name: string | null;
  bundle_discount: number | string | null;
  bundle_name: string | null;
  coupon_code: string | null;
  coupon_discount: number | string | null;
  items: AdminOrderItem[];
}

// The orders that GET /api/orders leaves out until they are asked for: how many
// there are, and how many of them were sent.
export interface OlderCounts {
  all: number;
  sent: number;
  // Differs once any of them changed, came or went.
  version: string;
}

export interface RecentOrders {
  orders: AdminOrder[];
  older: OlderCounts;
}

// One list, newest first. An order in both is shown as the recent load has it.
export function withOlder(recent: AdminOrder[], older: AdminOrder[]): AdminOrder[] {
  const known = new Set(recent.map((order) => order.id));
  return [...recent, ...older.filter((order) => !known.has(order.id))].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
  );
}

const FILTER_STATUSES: Record<Exclude<OrderFilter, 'all'>, OrderStatus[]> = {
  ready: ['PAID'],
  unpaid: ['PENDING'],
  sent: ['SHIPPED', 'DELIVERED'],
};

const sentTime = (order: AdminOrder) => Date.parse(order.shipped_at ?? order.created_at);

export function ordersInFilter(orders: AdminOrder[], filter: OrderFilter): AdminOrder[] {
  if (filter === 'all') return orders;
  const matching = orders.filter((order) => FILTER_STATUSES[filter].includes(order.status));
  return filter === 'sent' ? [...matching].sort((a, b) => sentTime(b) - sentTime(a)) : matching;
}

export function countOrders(orders: AdminOrder[]): Record<OrderFilter, number> {
  const count = (filter: OrderFilter) => ordersInFilter(orders, filter).length;
  return { ready: count('ready'), unpaid: count('unpaid'), sent: count('sent'), all: orders.length };
}

export const customerName = (order: Pick<AdminOrder, 'first_name' | 'last_name'>) =>
  `${order.first_name ?? ''} ${order.last_name ?? ''}`.trim() || 'ללא שם';

// The short number shown on the order page.
export const orderNumber = (order: Pick<AdminOrder, 'id'>) => order.id.slice(0, 8).toUpperCase();

// Digits in the local form, so 050-000, 050000 and +97250000 all compare.
export function localDigits(phone: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.startsWith('972') ? `0${digits.slice(3)}` : digits;
}

const LOOKS_LIKE_PHONE = /^[\d\s+().-]+$/;
const MIN_PHONE_DIGITS = 3;

// Searches every order, whatever filter is open.
export function searchOrders(orders: AdminOrder[], query: string): AdminOrder[] {
  const text = query.trim().toLowerCase();
  if (!text) return [];

  const digits = LOOKS_LIKE_PHONE.test(text) ? localDigits(text) : '';
  return orders.filter((order) => {
    if (digits.length >= MIN_PHONE_DIGITS && localDigits(order.phone).includes(digits)) return true;
    if (orderNumber(order).toLowerCase().startsWith(text)) return true;
    return [customerName(order), order.email, order.city].some((field) => field?.toLowerCase().includes(text));
  });
}

type ByType = Record<ShippingType, AdminOrder[]>;

export interface ShippingQueue {
  // Paid and never in a file, by the file they belong to.
  fresh: ByType;
  // Paid and already in a downloaded file: what is left is to mark them.
  inFiles: ByType;
  // The orders of the last file of each type: what downloading again gives.
  lastFiles: ByType;
  // Paid, with no shipping method on record, so no file includes them.
  other: AdminOrder[];
  // Paid, but waiting for a pre-order book.
  held: AdminOrder[];
  // Everything that can go out now, whether or not it is in a file.
  readyCount: number;
  // The latest download, or null before the first one.
  filesAt: string | null;
}

interface QueueOptions {
  includePreorders?: boolean;
  getProduct?: PreorderLookup;
}

const ofType = (orders: AdminOrder[], type: ShippingType) => orders.filter((order) => order.shipping_method === type);
const byType = (orders: AdminOrder[]): ByType => ({
  delivery: ofType(orders, 'delivery'),
  'pickup-point': ofType(orders, 'pickup-point'),
});

const latestFile = (orders: AdminOrder[]) =>
  orders.reduce<string | null>(
    (latest, { exported_at: at }) => (at && (!latest || Date.parse(at) > Date.parse(latest)) ? at : latest),
    null
  );

const lastFile = (orders: AdminOrder[]) => {
  const at = latestFile(orders);
  return orders.filter((order) => order.exported_at === at);
};

export function shippingQueue(
  orders: AdminOrder[],
  { includePreorders = false, getProduct }: QueueOptions = {}
): ShippingQueue {
  const isHeld = (order: AdminOrder) =>
    !order.exported_at &&
    classifyOrderShipping(order.items.map((item) => item.productId), getProduct) !== 'regular';

  const paid = orders.filter((order) => order.status === 'PAID');
  const held = paid.filter(isHeld);
  const ready = includePreorders ? paid : paid.filter((order) => !isHeld(order));
  const exported = ready.filter((order) => order.exported_at);
  const inFiles = byType(exported);
  const other = ready.filter((order) => order.shipping_method !== 'delivery' && order.shipping_method !== 'pickup-point');

  return {
    fresh: byType(ready.filter((order) => !order.exported_at)),
    inFiles,
    lastFiles: { delivery: lastFile(inFiles.delivery), 'pickup-point': lastFile(inFiles['pickup-point']) },
    other,
    held,
    readyCount: ready.length,
    filesAt: latestFile(exported),
  };
}
