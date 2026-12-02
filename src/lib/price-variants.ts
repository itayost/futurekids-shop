import type { Product } from '@/types';
import { discountedPrice } from './promo';
import { SALE, salePriceOf } from './sale';
import { whenNoPromo, whenPromo } from './price-clock';

// Every price a product can show over time, for pages that are prerendered with
// all of them: its own promo, the sitewide sale, and the list price. Each one
// carries the classes that let the head clock (lib/price-clock.ts) show it only
// in its window, so exactly one is visible at any moment and it always matches
// priceOf(), what the cart charges. A product's own promo wins over the sale.
export interface PriceVariant {
  key: 'promo' | 'sale' | 'regular';
  className: string;
  price: number;
  was: number | null;
  label: string | null;
  percent: number | null;
  // True while no coupon can be added on top of this price.
  noCoupons: boolean;
}

type Priced = Pick<Product, 'id' | 'price' | 'excludeFromSale' | 'promo'>;

const classes = (...names: string[]) => names.filter(Boolean).join(' ');

export function priceVariants(product: Priced): PriceVariant[] {
  const { promo } = product;
  const onSale = !product.excludeFromSale;
  const outsidePromo = promo ? whenNoPromo(product.id) : '';
  const variants: PriceVariant[] = [];

  if (promo) {
    variants.push({
      key: 'promo',
      className: whenPromo(product.id),
      price: discountedPrice(product.price, promo.percent),
      was: product.price,
      label: promo.label,
      percent: promo.percent,
      noCoupons: promo.excludeFromCoupons,
    });
  }
  if (onSale) {
    variants.push({
      key: 'sale',
      className: classes(outsidePromo, 'when-sale'),
      price: salePriceOf(product.price),
      was: product.price,
      label: `מבצע ${SALE.name}`,
      percent: SALE.percent,
      // Coupons are off sitewide while the sale runs (lib/coupons.ts).
      noCoupons: true,
    });
  }
  variants.push({
    key: 'regular',
    className: classes(outsidePromo, onSale ? 'when-regular' : ''),
    price: product.price,
    was: null,
    label: null,
    percent: null,
    noCoupons: false,
  });
  return variants;
}
