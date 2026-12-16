import { describe, it, expect } from 'vitest';
import { listPriceOf, priceEras } from './list-price';
import { PRICE_CLOCK_SCRIPT, PROMO_CSS } from './price-clock';
import { riddlesBook } from './products';
import { SALE } from './sale';

const FROM = Date.parse('2026-12-16T00:00:00+02:00');
const changing = { price: 120, priceChange: { price: 102, from: FROM } };

describe('listPriceOf', () => {
  it('is the old price until the change', () => expect(listPriceOf(changing, FROM - 1)).toBe(120));
  it('is the new price from the change on', () => {
    expect(listPriceOf(changing, FROM)).toBe(102);
    expect(listPriceOf(changing, Date.parse('2030-01-01T00:00:00Z'))).toBe(102);
  });
  it('is the price of a product with no change', () => expect(listPriceOf({ price: 75 }, FROM)).toBe(75));
});

describe('priceEras', () => {
  it('splits at the change', () =>
    expect(priceEras(changing)).toEqual([
      { price: 120, startsAt: null, endsAt: FROM },
      { price: 102, startsAt: FROM, endsAt: null },
    ]));
  it('has one open era with no change', () =>
    expect(priceEras({ price: 75 })).toEqual([{ price: 75, startsAt: null, endsAt: null }]));
});

describe('the riddles book', () => {
  // Left as decided before the sale was kept running: it becomes ₪102 when the
  // sale ends, which for now it does not.
  it('becomes ₪102 the moment the sale ends', () =>
    expect(riddlesBook.priceChange).toEqual({ price: 102, from: SALE.endsAt }));

  it('has a window on the head clock that never closes, and its hide rules', () => {
    expect(PRICE_CLOCK_SCRIPT).toContain(`["data-new-price-riddles-book-1",${SALE.endsAt},${Number.MAX_SAFE_INTEGER}]`);
    expect(PROMO_CSS).toContain('html:not([data-new-price-riddles-book-1]) .when-new-price-riddles-book-1{display:none!important}');
    expect(PROMO_CSS).toContain('html[data-new-price-riddles-book-1] .when-old-price-riddles-book-1{display:none!important}');
  });
});
