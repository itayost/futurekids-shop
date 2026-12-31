import { describe, it, expect } from 'vitest';
import { isSaleActive, priceOf, salePriceOf, SALE } from './sale';
import { bundles, products, riddlesBook, getProductById } from './products';

const DURING = Date.parse('2026-12-07T12:00:00+02:00');
const BEFORE = Date.parse('2026-11-28T12:00:00+02:00');
// Kept running past its first end, 15.12, with no end date for now.
const LATER = Date.parse('2027-03-01T12:00:00+02:00');

describe('isSaleActive', () => {
  it('is off one second before midnight into 29.11 Israel time', () =>
    expect(isSaleActive(Date.parse('2026-11-28T23:59:59+02:00'))).toBe(false));

  it('starts at midnight into Sunday 29.11 Israel time, where Black Friday closed', () =>
    expect(isSaleActive(Date.parse('2026-11-29T00:00:00+02:00'))).toBe(true));

  it('is still on one second before the end of Tuesday 15.12 Israel time', () =>
    expect(isSaleActive(Date.parse('2026-12-15T23:59:59+02:00'))).toBe(true));

  it('keeps running past midnight after Tuesday 15.12, with no end date for now', () => {
    expect(isSaleActive(Date.parse('2026-12-16T00:00:00+02:00'))).toBe(true);
    expect(isSaleActive(LATER)).toBe(true);
  });
});

describe('SALE', () => {
  it('is 15% off', () => expect(SALE.percent).toBe(15));
  it('is called the start-of-year sale', () => expect(SALE.name).toBe('תחילת שנה'));
});

describe('salePriceOf', () => {
  it.each([
    [75, 63],
    [30, 25],
    [210, 178],
    [270, 229],
    [320, 272],
  ])('rounds 15%% off %i down to %i', (list, sale) => expect(salePriceOf(list)).toBe(sale));

  // The site promises 15%, so rounding may only ever favour the customer.
  it('never gives less than 15% off anything in the catalog', () => {
    const prices = [...products.map((p) => p.price), ...bundles.map((b) => b.price)];
    for (const price of prices) {
      expect(salePriceOf(price)).toBeLessThanOrEqual(price * 0.85);
    }
  });

  it('always lands on a whole shekel', () => {
    for (const { price } of products) expect(Number.isInteger(salePriceOf(price))).toBe(true);
  });
});

describe('priceOf', () => {
  const book = getProductById('ai-book')!;

  it('charges the sale price during the sale', () => expect(priceOf(book, DURING)).toBe(63));

  it('charges the list price before the sale', () => expect(priceOf(book, BEFORE)).toBe(75));

  it('takes the riddles book from ₪120 to ₪102 while the sale runs', () => {
    expect(priceOf(riddlesBook, BEFORE)).toBe(120);
    expect(priceOf(riddlesBook, DURING)).toBe(102);
    expect(priceOf(riddlesBook, LATER)).toBe(102);
  });
});
