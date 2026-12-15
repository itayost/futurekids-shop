import { describe, expect, it } from 'vitest';
import {
  checkoutStartedHere,
  claimPurchase,
  parseOrderSummary,
  purchaseEcommerce,
  rememberCheckoutStarted,
  toOrderSummary,
  type OrderSummary,
} from './purchase';

const SUMMARY: OrderSummary = {
  id: 'order-1',
  items: [
    { productId: 'ai-book', name: 'בינה מלאכותית לילדים', price: 75, quantity: 1 },
    { productId: 'ai-workbook', name: 'חוברת פעילויות - בינה מלאכותית', price: 30, quantity: 2 },
  ],
  bundleDiscount: 0,
  couponCode: 'CLUB10',
  couponDiscount: 13.5,
  shipping: 25,
};

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  };
}

describe('toOrderSummary', () => {
  it('turns the database rows into numbers', () => {
    const summary = toOrderSummary(
      { id: 'order-1', bundle_discount: '0.00', coupon_code: 'CLUB10', coupon_discount: '13.50', shipping_cost: '25.00' },
      [
        { product_id: 'ai-book', product_name: 'בינה מלאכותית לילדים', quantity: 1, price: '75.00' },
        { product_id: 'ai-workbook', product_name: 'חוברת פעילויות - בינה מלאכותית', quantity: '2', price: '30.00' },
      ]
    );
    expect(summary).toEqual(SUMMARY);
  });

  it('reads missing discounts and coupon as none', () => {
    const summary = toOrderSummary(
      { id: 'order-2', bundle_discount: null, coupon_code: null, coupon_discount: null, shipping_cost: '0' },
      []
    );
    expect(summary).toMatchObject({ bundleDiscount: 0, couponCode: null, couponDiscount: 0, shipping: 0 });
  });
});

describe('purchaseEcommerce', () => {
  it('reports products after discounts as value, with shipping and tax apart', () => {
    const ecommerce = purchaseEcommerce(SUMMARY);
    expect(ecommerce).toMatchObject({
      transaction_id: 'order-1',
      currency: 'ILS',
      value: 121.5,
      shipping: 25,
      tax: 0,
      coupon: 'CLUB10',
    });
    expect(ecommerce.items).toHaveLength(2);
    expect(ecommerce.items[0]).toMatchObject({ item_id: 'ai-book', price: 67.5, discount: 7.5, quantity: 1 });
  });

  it('counts the bundle discount together with the coupon', () => {
    const ecommerce = purchaseEcommerce({ ...SUMMARY, bundleDiscount: 10, couponDiscount: 0, couponCode: null });
    expect(ecommerce.value).toBe(125);
    expect(ecommerce.coupon).toBe('');
  });
});

describe('parseOrderSummary', () => {
  it('accepts a well formed summary', () => {
    expect(parseOrderSummary(JSON.parse(JSON.stringify(SUMMARY)))).toEqual(SUMMARY);
  });

  it.each([
    ['nothing', null],
    ['no id', { ...SUMMARY, id: '' }],
    ['items that are not a list', { ...SUMMARY, items: 'x' }],
    ['a price that is not a number', { ...SUMMARY, items: [{ ...SUMMARY.items[0], price: '75' }] }],
    ['a zero quantity', { ...SUMMARY, items: [{ ...SUMMARY.items[0], quantity: 0 }] }],
    ['a missing shipping cost', { ...SUMMARY, shipping: undefined }],
  ])('rejects %s', (_label, value) => {
    expect(parseOrderSummary(value)).toBeNull();
  });
});

describe('claimPurchase', () => {
  it('claims an order once and refuses it after that', () => {
    const storage = memoryStorage();
    expect(claimPurchase('order-1', storage)).toBe(true);
    expect(claimPurchase('order-1', storage)).toBe(false);
    expect(claimPurchase('order-2', storage)).toBe(true);
  });

  it('remembers only the most recent orders', () => {
    const storage = memoryStorage();
    for (let i = 0; i < 25; i++) claimPurchase(`order-${i}`, storage);
    expect(JSON.parse(storage.data.get('ga4_purchases_sent')!)).toHaveLength(20);
    expect(claimPurchase('order-24', storage)).toBe(false);
  });

  it('starts over when the stored list is corrupt', () => {
    expect(claimPurchase('order-1', memoryStorage({ ga4_purchases_sent: '{not json' }))).toBe(true);
  });

  it('still claims when the browser refuses to store', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(claimPurchase('order-1', storage)).toBe(true);
  });
});

describe('checkoutStartedHere', () => {
  it('knows the orders whose checkout started in this browser', () => {
    const storage = memoryStorage();
    rememberCheckoutStarted('order-1', storage);
    expect(checkoutStartedHere('order-1', storage)).toBe(true);
    expect(checkoutStartedHere('order-2', storage)).toBe(false);
  });

  it('is false in a browser that never started a checkout', () => {
    expect(checkoutStartedHere('order-1', memoryStorage())).toBe(false);
  });

  it('remembers only the most recent orders', () => {
    const storage = memoryStorage();
    for (let i = 0; i < 25; i++) rememberCheckoutStarted(`order-${i}`, storage);
    expect(checkoutStartedHere('order-0', storage)).toBe(false);
    expect(checkoutStartedHere('order-24', storage)).toBe(true);
  });

  it('does not throw when the browser refuses to store', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => rememberCheckoutStarted('order-1', storage)).not.toThrow();
  });
});
