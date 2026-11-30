import { cartEcommerce, type ItemLine } from './ga4';

// What the purchase event needs to know about a paid order. No personal
// details: the verify route hands this to the browser.
export interface OrderSummary {
  id: string;
  items: ItemLine[];
  bundleDiscount: number;
  couponCode: string | null;
  couponDiscount: number;
  shipping: number;
}

type Row = Record<string, unknown>;

const toNumber = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

// Postgres numerics arrive as strings.
export function toOrderSummary(order: Row, items: Row[]): OrderSummary {
  return {
    id: String(order.id),
    items: items.map((item) => ({
      productId: String(item.product_id),
      name: String(item.product_name),
      price: toNumber(item.price),
      quantity: toNumber(item.quantity),
    })),
    bundleDiscount: toNumber(order.bundle_discount),
    couponCode: typeof order.coupon_code === 'string' && order.coupon_code ? order.coupon_code : null,
    couponDiscount: toNumber(order.coupon_discount),
    shipping: toNumber(order.shipping_cost),
  };
}

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

function isLine(value: unknown): value is ItemLine {
  if (typeof value !== 'object' || value === null) return false;
  const line = value as Row;
  return (
    typeof line.productId === 'string' &&
    typeof line.name === 'string' &&
    isAmount(line.price) &&
    isAmount(line.quantity) &&
    line.quantity > 0
  );
}

// The browser's check on what the verify route sent back.
export function parseOrderSummary(value: unknown): OrderSummary | null {
  if (typeof value !== 'object' || value === null) return null;
  const order = value as Row;
  const valid =
    typeof order.id === 'string' &&
    order.id.length > 0 &&
    Array.isArray(order.items) &&
    order.items.every(isLine) &&
    isAmount(order.bundleDiscount) &&
    isAmount(order.couponDiscount) &&
    isAmount(order.shipping) &&
    (order.couponCode === null || typeof order.couponCode === 'string');
  if (!valid) return null;

  return {
    id: order.id as string,
    items: (order.items as ItemLine[]).map(({ productId, name, price, quantity }) => ({ productId, name, price, quantity })),
    bundleDiscount: order.bundleDiscount as number,
    couponCode: order.couponCode as string | null,
    couponDiscount: order.couponDiscount as number,
    shipping: order.shipping as number,
  };
}

// value is the products after every discount; shipping and tax go in their own
// fields. Prices already include VAT, so tax is reported as 0.
export function purchaseEcommerce(order: OrderSummary) {
  return {
    ...cartEcommerce(order.items, { discount: order.bundleDiscount + order.couponDiscount }),
    transaction_id: order.id,
    shipping: order.shipping,
    tax: 0,
    coupon: order.couponCode ?? '',
  };
}

const SENT_KEY = 'ga4_purchases_sent';
const REMEMBERED_ORDERS = 20;

// True the first time an order is seen in this browser, so a refresh or a
// return visit to the success page does not report the purchase again.
export function claimPurchase(orderId: string, storage: Pick<Storage, 'getItem' | 'setItem'>): boolean {
  let sent: string[] = [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SENT_KEY) ?? '[]');
    if (Array.isArray(parsed)) sent = parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    sent = [];
  }

  if (sent.includes(orderId)) return false;

  try {
    storage.setItem(SENT_KEY, JSON.stringify([...sent, orderId].slice(-REMEMBERED_ORDERS)));
  } catch {
    // Storage full or blocked: report this once rather than never.
  }
  return true;
}
