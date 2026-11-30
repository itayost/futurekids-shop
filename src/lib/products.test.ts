import { describe, expect, it } from 'vitest';
import {
  books,
  getAllProducts,
  getProductById,
  getProductBySlug,
  hasTestProduct,
  isTestOnlyOrder,
  products,
  testProduct,
  workbooks,
} from './products';

describe('the ₪10 test product', () => {
  it('is never listed: not in the catalog, the trilogy lists or by slug', () => {
    expect(products).not.toContain(testProduct);
    expect(getAllProducts()).not.toContain(testProduct);
    expect([...books, ...workbooks]).not.toContain(testProduct);
    expect(getProductBySlug(testProduct.slug)).toBeUndefined();
  });

  it('is found by id, so checkout can price and charge it', () => {
    expect(getProductById('test-product')).toBe(testProduct);
    expect(testProduct.price).toBe(10);
  });

  it('keeps out of the sale and coupons, so it is charged exactly its price', () => {
    expect(testProduct.excludeFromSale).toBe(true);
    expect(testProduct.excludeFromCoupons).toBe(true);
  });
});

describe('isTestOnlyOrder', () => {
  it('is true when every line is a test product', () => {
    expect(isTestOnlyOrder(['test-product'])).toBe(true);
    expect(isTestOnlyOrder(['test-product', 'test-product'])).toBe(true);
  });

  it('is false once a real product is in the order', () => {
    expect(isTestOnlyOrder(['test-product', 'ai-book'])).toBe(false);
    expect(isTestOnlyOrder(['ai-book'])).toBe(false);
  });

  it('is false for an empty order and for unknown ids', () => {
    expect(isTestOnlyOrder([])).toBe(false);
    expect(isTestOnlyOrder(['no-such-product'])).toBe(false);
  });
});

describe('hasTestProduct', () => {
  it('spots a test product alone or next to a real one', () => {
    expect(hasTestProduct(['test-product'])).toBe(true);
    expect(hasTestProduct(['ai-book', 'test-product'])).toBe(true);
  });

  it('is false for a regular or empty order', () => {
    expect(hasTestProduct(['ai-book', 'riddles-book-1'])).toBe(false);
    expect(hasTestProduct([])).toBe(false);
  });
});
