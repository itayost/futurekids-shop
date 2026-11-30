import { computeBundleDiscount } from './bundle-discount';
import { getProductById, isTestOnlyOrder } from './products';
import { isSaleActive, priceOf } from './sale';
import { isShippingMethod, shippingCostFor, type ShippingMethod } from './shipping';

interface CartLine {
  productId: string;
  quantity: number;
  price: number;
}

export type PricedLine<T extends CartLine> = T & { regularPrice: number };

export interface PricedCart<T extends CartLine> {
  lines: PricedLine<T>[];
  subtotal: number;
  bundleDiscount: number;
  bundleName: string | null;
  // Products after the bundle discount, before coupon and shipping.
  total: number;
  // What the sale takes off the price the same cart costs on a regular day.
  saleSavings: number;
}

const lineSum = (lines: { quantity: number }[], price: (i: number) => number) =>
  lines.reduce((sum, line, i) => sum + price(i) * line.quantity, 0);

// The one definition of what a cart costs at a given moment, shared by the
// storefront and the checkout server so they cannot disagree. Prices always come
// from the catalog: a price stored in the cart goes stale the moment a sale
// starts or ends, and showing less than checkout charges is the damaging
// direction. A stored price is only a fallback for a product no longer listed.
export function priceCart<T extends CartLine>(items: T[], now: number): PricedCart<T> {
  const lines = items.map((item) => {
    const product = getProductById(item.productId);
    return {
      ...item,
      price: product ? priceOf(product, now) : item.price,
      regularPrice: product ? product.price : item.price,
    };
  });

  const units = lines.map(({ productId, quantity }) => ({ productId, quantity }));
  const subtotal = lineSum(lines, (i) => lines[i].price);
  const { bundleDiscount, bundleName } = computeBundleDiscount(units, { sale: isSaleActive(now) });
  const total = subtotal - bundleDiscount;
  const regularTotal = lineSum(lines, (i) => lines[i].regularPrice) - computeBundleDiscount(units).bundleDiscount;

  return { lines, subtotal, bundleDiscount, bundleName, total, saleSavings: regularTotal - total };
}

// What shipping costs for an order: the free shipping thresholds, except that an
// order of only test products has nothing to ship. The checkout page and API both
// use it, so the test is charged its price and the two never disagree.
export function orderShippingCost(method: ShippingMethod, productsTotal: number, productIds: string[]): number {
  return isTestOnlyOrder(productIds) ? 0 : shippingCostFor(method, productsTotal);
}

// A reminder email quotes an order that may have been priced on the other side
// of the sale or a promo window. Re-quote it at today's prices when they moved,
// including whether it now ships free; otherwise keep the stored total, which
// may legitimately include a coupon. An order with no known method keeps its
// stored shipping cost.
export function repriceForReminder<T extends CartLine>(
  items: T[],
  total: number,
  shipping: { method: string | null; cost: number },
  now: number
): { items: T[]; total: number } {
  const priced = priceCart(items, now);
  const moved = priced.lines.some((line, i) => line.price !== items[i].price);
  if (!moved) return { items, total };
  const shippingCost = isShippingMethod(shipping.method)
    ? shippingCostFor(shipping.method, priced.total)
    : shipping.cost;
  return { items: priced.lines, total: priced.total + shippingCost };
}
