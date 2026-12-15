import type { Product } from '@/types';
import { priceEras } from './list-price';
import { discountedPrice } from './promo';
import { SALE, salePriceOf } from './sale';
import { whenNewPrice, whenNoPromo, whenOldPrice, whenPromo } from './price-clock';

// Every price a product can show over time, for pages that are prerendered with
// all of them: its own promo, the sitewide sale, and the list price, once for
// each list price it has (lib/list-price.ts). Each one carries the classes that
// let the head clock (lib/price-clock.ts) show it only in its window, so exactly
// one is visible at any moment and it always matches priceOf(), what the cart
// charges. A product's own promo wins over the sale.
export interface PriceVariant {
  // Unique per variant, for React keys: the kind, plus the list price's start
  // for a product whose list price changes.
  id: string;
  key: 'promo' | 'sale' | 'regular';
  className: string;
  price: number;
  was: number | null;
  label: string | null;
  percent: number | null;
  // True while no coupon can be added on top of this price.
  noCoupons: boolean;
}

type Priced = Pick<Product, 'id' | 'price' | 'priceChange' | 'excludeFromSale' | 'promo'>;

const classes = (...names: string[]) => names.filter(Boolean).join(' ');

export function priceVariants(product: Priced): PriceVariant[] {
  const { promo } = product;
  const onSale = !product.excludeFromSale;
  const outsidePromo = promo ? whenNoPromo(product.id) : '';
  const variants: PriceVariant[] = [];

  for (const era of priceEras(product)) {
    const inEra = era.startsAt !== null ? whenNewPrice(product.id) : era.endsAt !== null ? whenOldPrice(product.id) : '';
    const id = (key: PriceVariant['key']) => (era.startsAt !== null ? `${key}-${era.startsAt}` : key);

    if (promo) {
      variants.push({
        id: id('promo'),
        key: 'promo',
        className: classes(whenPromo(product.id), inEra),
        price: discountedPrice(era.price, promo.percent),
        was: era.price,
        label: promo.label,
        percent: promo.percent,
        noCoupons: promo.excludeFromCoupons,
      });
    }
    if (onSale) {
      variants.push({
        id: id('sale'),
        key: 'sale',
        className: classes(outsidePromo, 'when-sale', inEra),
        price: salePriceOf(era.price),
        was: era.price,
        label: `מבצע ${SALE.name}`,
        percent: SALE.percent,
        // Coupons are off sitewide while the sale runs (lib/coupons.ts).
        noCoupons: true,
      });
    }
    variants.push({
      id: id('regular'),
      key: 'regular',
      className: classes(outsidePromo, onSale ? 'when-regular' : '', inEra),
      price: era.price,
      was: null,
      label: null,
      percent: null,
      noCoupons: false,
    });
  }
  return variants;
}
