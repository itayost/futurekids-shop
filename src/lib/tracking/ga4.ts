import { getProductById } from '@/lib/products';
import { priceOf } from '@/lib/sale';

// GA4 ecommerce payloads, built in the shape of the KidCode tracking spec.
// Pure: every price comes from the catalog at a moment the caller passes in.

export const CURRENCY = 'ILS';
export const ITEM_BRAND = 'KidCode';

const CATEGORY_BY_TYPE: Record<string, string> = {
  book: 'ספרים',
  workbook: 'חוברות פעילות',
};

// One product and how many of it, at the unit price it sells for right now.
export interface ItemLine {
  productId: string;
  name: string;
  price: number;
  quantity: number;
}

export interface Ga4Item {
  item_id: string;
  item_name: string;
  item_brand: string;
  item_category?: string;
  price: number;
  quantity?: number;
  discount?: number;
  index?: number;
}

export interface CartEcommerce {
  currency: string;
  value: number;
  items: Ga4Item[];
}

export const round2 = (n: number): number => Math.round(n * 100) / 100;

const gross = (lines: ItemLine[]): number => lines.reduce((sum, line) => sum + line.price * line.quantity, 0);

// A product no longer in the catalog keeps the name and price stored with it.
export function lineFor(
  productId: string,
  quantity: number,
  now: number,
  fallback?: { name: string; price: number }
): ItemLine {
  const product = getProductById(productId);
  if (product) return { productId, name: product.name, price: priceOf(product, now), quantity };
  return { productId, name: fallback?.name ?? productId, price: fallback?.price ?? 0, quantity };
}

function baseItem(productId: string, name: string, price: number): Ga4Item {
  const type = getProductById(productId)?.type;
  const category = type ? CATEGORY_BY_TYPE[type] : undefined;
  return {
    item_id: productId,
    item_name: name,
    item_brand: ITEM_BRAND,
    ...(category ? { item_category: category } : {}),
    price,
  };
}

export function toItem(line: ItemLine): Ga4Item {
  return { ...baseItem(line.productId, line.name, line.price), quantity: line.quantity };
}

// An order-level discount (bundle, coupon) spread over the units in proportion
// to their price, so each item's price is what it really cost, as the spec's
// purchase example does. Per-unit rounding can leave item revenue a cent or so
// per unit away from `value`; `value` itself is exact.
export function cartEcommerce(lines: ItemLine[], options: { discount?: number } = {}): CartEcommerce {
  const total = gross(lines);
  const discount = Math.min(Math.max(options.discount ?? 0, 0), total);
  const share = total > 0 ? discount / total : 0;

  const items = lines.map((line) => {
    const item = toItem(line);
    const unitDiscount = round2(line.price * share);
    if (unitDiscount === 0) return item;
    return { ...item, price: round2(Math.max(line.price - unitDiscount, 0)), discount: unitDiscount };
  });

  return { currency: CURRENCY, value: round2(total - discount), items };
}

// Products as shown in a list, in their on-page order. No quantity: nothing
// has been chosen yet.
export function listEcommerce(listId: string, listName: string, productIds: string[], now: number) {
  const items = productIds.flatMap((id) => {
    const product = getProductById(id);
    return product ? [baseItem(product.id, product.name, priceOf(product, now))] : [];
  });
  return {
    item_list_id: listId,
    item_list_name: listName,
    items: items.map((item, index) => ({ ...item, index })),
  };
}
