import { describe, expect, it } from 'vitest';
import { getProductById } from '@/lib/products';
import { priceOf } from '@/lib/sale';
import { cartEcommerce, lineFor, listEcommerce, toItem } from './ga4';

// A day with no sale and no launch price running: the sale's eve.
const REGULAR_DAY = Date.parse('2026-11-28T12:00:00+02:00');
// The sitewide sale, 15% off from 29.11, now the start-of-year sale.
const HANUKKAH = Date.parse('2026-12-07T12:00:00+02:00');

describe('lineFor', () => {
  it('prices a catalog product at the given moment', () => {
    expect(lineFor('ai-book', 2, REGULAR_DAY)).toEqual({
      productId: 'ai-book',
      name: 'בינה מלאכותית לילדים',
      price: 75,
      quantity: 2,
    });
  });

  it('uses the sale price while a sale runs', () => {
    const product = getProductById('ai-book')!;
    expect(lineFor('ai-book', 1, HANUKKAH).price).toBe(priceOf(product, HANUKKAH));
    expect(lineFor('ai-book', 1, HANUKKAH).price).toBeLessThan(75);
  });

  it('falls back to the stored name and price for a product no longer listed', () => {
    expect(lineFor('gone', 1, REGULAR_DAY, { name: 'Old book', price: 40 })).toEqual({
      productId: 'gone',
      name: 'Old book',
      price: 40,
      quantity: 1,
    });
  });
});

describe('toItem', () => {
  it('maps a book to a GA4 item with brand and category', () => {
    expect(toItem({ productId: 'ai-book', name: 'בינה מלאכותית לילדים', price: 75, quantity: 1 })).toEqual({
      item_id: 'ai-book',
      item_name: 'בינה מלאכותית לילדים',
      item_brand: 'KidCode',
      item_category: 'ספרים',
      price: 75,
      quantity: 1,
    });
  });

  it('puts workbooks in their own category', () => {
    expect(toItem({ productId: 'ai-workbook', name: 'x', price: 30, quantity: 1 }).item_category).toBe('חוברות פעילות');
  });

  it('leaves out the category for a product it does not know', () => {
    expect(toItem({ productId: 'gone', name: 'x', price: 30, quantity: 1 })).not.toHaveProperty('item_category');
  });
});

describe('cartEcommerce', () => {
  it('sums the lines into value when nothing is discounted', () => {
    const result = cartEcommerce([{ productId: 'ai-book', name: 'a', price: 75, quantity: 2 }]);
    expect(result.currency).toBe('ILS');
    expect(result.value).toBe(150);
    expect(result.items[0]).toMatchObject({ price: 75, quantity: 2 });
    expect(result.items[0]).not.toHaveProperty('discount');
  });

  it('spreads an order discount over the units, as in the spec example', () => {
    const result = cartEcommerce([{ productId: '123', name: 'בינה מלאכותית', price: 89, quantity: 2 }], { discount: 26.7 });
    expect(result.value).toBe(151.3);
    expect(result.items[0]).toMatchObject({ price: 75.65, discount: 13.35, quantity: 2 });
  });

  it('keeps item revenue within a cent per unit of the value', () => {
    const lines = [
      { productId: 'ai-book', name: 'a', price: 75, quantity: 1 },
      { productId: 'ai-workbook', name: 'b', price: 30, quantity: 3 },
      { productId: 'riddles-book-1', name: 'c', price: 120, quantity: 1 },
    ];
    const result = cartEcommerce(lines, { discount: 47 });
    const itemRevenue = result.items.reduce((sum, item) => sum + item.price * (item.quantity ?? 0), 0);
    expect(result.value).toBe(238);
    expect(Math.abs(itemRevenue - result.value)).toBeLessThanOrEqual(5 * 0.01);
  });

  it('never goes below zero when the discount covers every product', () => {
    const result = cartEcommerce([{ productId: 'ai-book', name: 'a', price: 75, quantity: 1 }], { discount: 100 });
    expect(result.value).toBe(0);
    expect(result.items[0]).toMatchObject({ price: 0, discount: 75 });
  });
});

describe('listEcommerce', () => {
  it('lists products in order, with their position and no quantity', () => {
    expect(listEcommerce('books', 'ספרי KidCode', ['ai-book', 'ai-workbook'], REGULAR_DAY)).toEqual({
      item_list_id: 'books',
      item_list_name: 'ספרי KidCode',
      items: [
        { item_id: 'ai-book', item_name: 'בינה מלאכותית לילדים', item_brand: 'KidCode', item_category: 'ספרים', price: 75, index: 0 },
        { item_id: 'ai-workbook', item_name: 'חוברת פעילויות - בינה מלאכותית', item_brand: 'KidCode', item_category: 'חוברות פעילות', price: 30, index: 1 },
      ],
    });
  });

  it('skips ids that are not in the catalog and keeps positions consecutive', () => {
    const { items } = listEcommerce('books', 'x', ['gone', 'ai-book'], REGULAR_DAY);
    expect(items.map((item) => [item.item_id, item.index])).toEqual([['ai-book', 0]]);
  });
});
