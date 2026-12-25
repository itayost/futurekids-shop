import { describe, it, expect } from 'vitest';
import { listPriceOf, priceEras } from './list-price';
import { priceChangeCss } from './price-clock';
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

describe('a dated list price on the page', () => {
  it('has hide rules for each side of the change', () => {
    const css = priceChangeCss(['some-book']);
    expect(css).toContain('html:not([data-new-price-some-book]) .when-new-price-some-book{display:none!important}');
    expect(css).toContain('html[data-new-price-some-book] .when-old-price-some-book{display:none!important}');
  });
});

describe('the riddles book', () => {
  // The bundles with it are priced off ₪120, so a change here needs new bundle
  // discounts too (lib/bundle-discount.ts).
  it('lists at ₪120, also after the sale', () => {
    expect(listPriceOf(riddlesBook, SALE.startsAt)).toBe(120);
    expect(listPriceOf(riddlesBook, SALE.endsAt)).toBe(120);
  });
});
