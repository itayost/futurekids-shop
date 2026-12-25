import { describe, it, expect } from 'vitest';
import { priceCart, repriceForReminder } from './cart-pricing';

// Before the sitewide sale.
const DURING = Date.parse('2026-11-20T12:00:00+02:00');
// A regular day: the eve of the sitewide sale, which has no end date for now.
const REGULAR = Date.parse('2026-11-28T12:00:00+02:00');
// The days of the ended Shopping IL sale, now priced like any other day.
const SHOPPING_IL = Date.parse('2026-11-04T12:00:00+02:00');
// The sitewide sale, 15% off from 29.11, renamed the end-of-year sale on 15.12
// and kept running. It takes the riddles book from ₪120 to ₪102.
const SALE_DAY = Date.parse('2026-12-07T12:00:00+02:00');
const PAST_FIRST_END = Date.parse('2026-12-16T00:00:00+02:00');

const line = (productId: string, quantity = 1, price = 0) => ({ productId, quantity, price });
const BOOKS = ['ai-book', 'encryption-book', 'algorithms-book'];
const WORKBOOKS = ['ai-workbook', 'encryption-workbook', 'algorithms-workbook'];
const set = (workbookQty: number) => [
  ...BOOKS.map((id) => line(id)),
  ...(workbookQty > 0 ? WORKBOOKS.map((id) => line(id, workbookQty)) : []),
];

describe('priceCart before the sale', () => {

  it('leaves the trilogy at list price with no savings', () => {
    const cart = priceCart([line('ai-book'), line('ai-workbook')], DURING);
    expect(cart.lines.map((l) => l.price)).toEqual([75, 30]);
    expect(cart.total).toBe(105);
    expect(cart.saleSavings).toBe(0);
  });

  it('adds the riddles book to a discounted bundle without touching the bundle', () => {
    const cart = priceCart([...set(1), line('riddles-book-1')], REGULAR);
    expect(cart.total).toBe(270 + 120);
    expect(cart.saleSavings).toBe(0);
  });
});

describe('priceCart during the sale', () => {
  it('takes 15% off the trilogy, rounded down per unit', () => {
    const cart = priceCart([line('ai-book'), line('ai-workbook')], SALE_DAY);
    expect(cart.lines.map((l) => l.price)).toEqual([63, 25]);
    expect(cart.lines.map((l) => l.regularPrice)).toEqual([75, 30]);
    expect(cart.total).toBe(88);
    expect(cart.saleSavings).toBe(17);
  });

  // Each bundle lands on 15% off its regular bundle price, rounded down.
  it.each([
    ['books', 0, 178, 210],
    ['researchers', 1, 229, 270],
    ['experts', 2, 272, 320],
    ['host', 4, 323, 380],
  ])('charges the %s bundle its sale price', (_name, workbookQty, total, regular) => {
    const cart = priceCart(set(workbookQty), SALE_DAY);
    expect(cart.total).toBe(total);
    expect(cart.saleSavings).toBe(regular - total);
  });

  it('charges one topic of the host bundle its sale price', () => {
    const cart = priceCart([line('encryption-book'), line('encryption-workbook', 4)], SALE_DAY);
    expect(cart.total).toBe(136);
    expect(cart.saleSavings).toBe(160 - 136);
    expect(cart.bundleName).toBe('מארז נושא אחד');
  });

  it('takes the riddles book from ₪120 to ₪102', () => {
    const cart = priceCart([line('riddles-book-1')], SALE_DAY);
    expect(cart.total).toBe(102);
    expect(cart.lines[0].regularPrice).toBe(120);
    expect(cart.saleSavings).toBe(18);
  });

  it('adds the riddles book at ₪102 to a sale-priced bundle', () => {
    const cart = priceCart([...set(1), line('riddles-book-1')], SALE_DAY);
    expect(cart.total).toBe(229 + 102);
    expect(cart.saleSavings).toBe(41 + 18);
  });

  // The client's call of 15.12.2026: everything stays exactly as it is.
  it('keeps every price the same past midnight into 16.12', () => {
    const cart = [line('ai-book'), line('ai-workbook'), line('riddles-book-1')];
    expect(priceCart(cart, PAST_FIRST_END)).toEqual(priceCart(cart, PAST_FIRST_END - 1));
    expect(priceCart(cart, PAST_FIRST_END).total).toBe(63 + 25 + 102);
  });
});

describe('priceCart with the second riddles book', () => {
  const SET = [line('riddles-book-1'), line('riddles-book-2')];

  it.each([
    ['alone', [line('riddles-book-2')], 86, 102, null],
    ['with the first', SET, 172, 193, 'מארז חידות'],
    ['with everything', [...set(1), ...SET], 390, 450, 'ספריית המדענים והבלשים'],
  ])('charges it %s the advertised price', (_name, lines, sale, regular, bundleName) => {
    expect(priceCart(lines, SALE_DAY)).toMatchObject({ total: sale, bundleName, saleSavings: regular - sale });
    expect(priceCart(lines, REGULAR)).toMatchObject({ total: regular, bundleName });
  });
});

describe('priceCart outside any promo', () => {
  it('charges list price with no savings', () => {
    const cart = priceCart([line('ai-book'), line('ai-workbook')], REGULAR);
    expect(cart.total).toBe(105);
    expect(cart.saleSavings).toBe(0);
  });

  // The bundle tiers keep their regular discount on every day.
  it.each([
    ['books', 0, 210],
    ['researchers', 1, 270],
    ['experts', 2, 320],
    ['host', 4, 380],
  ])('charges the %s bundle its regular price', (_name, workbookQty, total) => {
    expect(priceCart(set(workbookQty), REGULAR).total).toBe(total);
    expect(priceCart(set(workbookQty), SHOPPING_IL).total).toBe(total);
  });

  it('charges one topic of the host bundle ₪160', () =>
    expect(priceCart([line('ai-book'), line('ai-workbook', 4)], REGULAR).total).toBe(160));

  it('no longer discounts anything on the days of the ended Shopping IL sale', () => {
    const cart = priceCart([line('ai-book'), line('ai-workbook')], SHOPPING_IL);
    expect(cart.total).toBe(105);
    expect(cart.saleSavings).toBe(0);
  });

  it('charges the riddles book its ₪120 list price', () => {
    const cart = priceCart([line('riddles-book-1')], REGULAR);
    expect(cart.total).toBe(120);
    expect(cart.saleSavings).toBe(0);
  });

  // The bug this module exists for: a cart filled during the sale sits in
  // localStorage with ₪63 on it, then shows ₪63 while iCount charges ₪75.
  it('ignores a stale price stored in the cart', () => {
    const cart = priceCart([line('ai-book', 1, 63)], REGULAR);
    expect(cart.lines[0].price).toBe(75);
    expect(cart.total).toBe(75);
  });

  it('keeps the stored price of a product no longer in the catalog', () => {
    const cart = priceCart([line('delisted', 2, 40)], REGULAR);
    expect(cart.total).toBe(80);
  });

  it('keeps extra fields on each line', () => {
    const cart = priceCart([{ ...line('ai-book'), name: 'שם' }], REGULAR);
    expect(cart.lines[0].name).toBe('שם');
  });
});

describe('repriceForReminder', () => {
  const item = (productId: string, price: number, quantity = 1) => ({ productId, name: productId, quantity, price });
  const pickup = { method: 'pickup-point', cost: 20 };

  // Abandoned during a sale, reminded after it: must not quote the sale price.
  // The list price clears the ₪120 free pickup threshold; the sale price does not.
  const SET = (book: number, workbook: number) => [item('ai-book', book), item('ai-workbook', workbook, 2)];
  it('re-quotes a sale-priced order at list price after the sale', () => {
    const result = repriceForReminder(SET(63, 25), 113 + 20, pickup, REGULAR);
    expect(result.items.map((i) => i.price)).toEqual([75, 30]);
    expect(result.total).toBe(135);
  });

  it('re-quotes a list-priced order at the sale price while it runs', () => {
    const result = repriceForReminder(SET(75, 30), 135, pickup, SALE_DAY);
    expect(result.items.map((i) => i.price)).toEqual([63, 25]);
    expect(result.total).toBe(113 + 20);
  });

  // An order placed during the Shopping IL sale stored ₪63; today it costs ₪75,
  // still under the free pickup threshold.
  it('re-quotes an order priced during the ended Shopping IL sale', () => {
    const result = repriceForReminder([item('ai-book', 63)], 83, pickup, REGULAR);
    expect(result.items[0].price).toBe(75);
    expect(result.total).toBe(95);
  });

  // A coupon order's total already reflects its discount; leave it alone when
  // nothing about the prices has moved.
  it('leaves the order total untouched when prices have not changed', () => {
    const result = repriceForReminder([item('ai-book', 75)], 87, pickup, REGULAR);
    expect(result.total).toBe(87);
  });

  it('keeps an item that is no longer in the catalog at its stored price', () => {
    const result = repriceForReminder([item('delisted', 40)], 60, pickup, REGULAR);
    expect(result.items[0].price).toBe(40);
    expect(result.total).toBe(60);
  });

  // ₪113 paid ₪20 to a pickup point during the sale; at list price the same
  // cart is ₪135, which ships free.
  it('re-checks free shipping at the new prices', () => {
    const result = repriceForReminder([item('ai-book', 63), item('ai-workbook', 25, 2)], 113 + 20, pickup, REGULAR);
    expect(result.total).toBe(135);
  });

  // Abandoned at list price, reminded during the sale: quote the sale price,
  // which drops ₪135 under the free pickup threshold.
  it('re-quotes a list-priced order at the sale price, losing free pickup', () => {
    const result = repriceForReminder([item('ai-book', 75), item('ai-workbook', 30, 2)], 135, pickup, SALE_DAY);
    expect(result.items.map((i) => i.price)).toEqual([63, 25]);
    expect(result.total).toBe(113 + 20);
  });

  it('keeps the stored shipping cost for an order with no known method', () => {
    const result = repriceForReminder([item('ai-book', 63), item('ai-workbook', 25)], 108, { method: null, cost: 20 }, REGULAR);
    expect(result.total).toBe(125);
  });
});
