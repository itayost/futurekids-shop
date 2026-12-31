import type { Product } from '@/types';
import { listPriceOf } from './list-price';
import { activePromo, discountedPrice } from './promo';

// The sitewide sale. Everything time-boxed reads from here, so it turns itself
// on and off with no deploy at either end, and goes inert once the window passes.
// The banner, price tags, popup, welcome email, checkout note and coupon message
// all take the name from here too. No end date is shown anywhere, at the
// client's request.
export const SALE = {
  // Began as the Hanukkah sale; renamed the end-of-year sale on 15.12.2026
  // and the start-of-year sale for the new year, as the client chose to keep it running.
  name: 'תחילת שנה',
  percent: 15,
  // Picks up at midnight Israel time (UTC+2 through December) where Black Friday
  // closed, 29.11.
  startsAt: Date.parse('2026-11-29T00:00:00+02:00'),
  // No end date for now, at the client's request of 15.12.2026: the latest
  // moment a Date can hold. Set a real end here to close it with no deploy.
  endsAt: 8.64e15,
} as const;

export function isSaleActive(now: number): boolean {
  return now >= SALE.startsAt && now < SALE.endsAt;
}

// Rounded down to a whole shekel (the client's call): the site promises 15%, so
// rounding may only ever favour the customer.
export function salePriceOf(price: number): number {
  return discountedPrice(price, SALE.percent);
}

// What a product costs at a given moment. A product's own promo wins over the
// sitewide sale; the two never stack. Either takes its percent off the list
// price in force at that moment (lib/list-price.ts).
export function priceOf(
  product: Pick<Product, 'price' | 'priceChange' | 'excludeFromSale' | 'promo'>,
  now: number
): number {
  const list = listPriceOf(product, now);
  const promo = activePromo(product, now);
  if (promo) return discountedPrice(list, promo.percent);
  return isSaleActive(now) && !product.excludeFromSale ? salePriceOf(list) : list;
}

// The prerendered pages carry both prices; the head clock in lib/price-clock.ts
// sets data-sale on <html> and .when-sale in globals.css shows the right one.
