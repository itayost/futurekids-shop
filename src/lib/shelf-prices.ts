import type { Product } from '@/types';
import { priceVariants } from './price-variants';
import { riddlesBook } from './products';
import { SALE, salePriceOf } from './sale';
import { FREE_SHIPPING_FROM } from './shipping';

// The prices the product shelf and the bundle pages show. The pages are
// prerendered with every price an offer can have, and the head clock
// (lib/price-clock.ts) shows the one in force through its classes; a test checks
// that it is always what the cart charges.
export interface ShownPrice {
  key: 'promo' | 'sale' | 'regular';
  className: string;
  now: number;
  was: number | null;
  tag: string | null;
}

const SALE_TAG = `מבצע ${SALE.name}`;

function saleOrRegular(sale: number, regular: number, regularWas: number | null = null): ShownPrice[] {
  return [
    { key: 'sale', className: 'when-sale', now: sale, was: regular, tag: SALE_TAG },
    { key: 'regular', className: 'when-regular', now: regular, was: regularWas, tag: null },
  ];
}

// The sale rounds each unit, so a pair is the sum of its sale prices rather than
// 15% off the sum.
export function pairPrices(book: Product, workbook: Product): ShownPrice[] {
  return saleOrRegular(salePriceOf(book.price) + salePriceOf(workbook.price), book.price + workbook.price);
}

// Outside the sale, a bundle that advertises what its products cost apart
// strikes that price; the host bundle does not.
export function bundlePrices(bundle: { price: number; originalPrice?: number }): ShownPrice[] {
  return saleOrRegular(salePriceOf(bundle.price), bundle.price, bundle.originalPrice ?? null);
}

export function riddlesPrices(): ShownPrice[] {
  return priceVariants(riddlesBook).map(({ key, className, price, was, label }) => ({
    key,
    className,
    now: price,
    was,
    tag: key === 'sale' ? SALE_TAG : label,
  }));
}

// What a bundle's price earns at checkout, if anything (lib/shipping.ts).
export function shippingLine(price: number): string | null {
  if (price >= FREE_SHIPPING_FROM.delivery) return 'משלוח חינם, גם עד הבית';
  if (price >= FREE_SHIPPING_FROM['pickup-point']) return 'משלוח חינם לנקודת חלוקה';
  return null;
}
