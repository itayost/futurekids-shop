import { describe, it, expect } from 'vitest';
import {
  normalizeCode,
  parseCouponRow,
  computeCouponDiscount,
  validateCoupon,
  validateCouponForCart,
  parseCouponCartItems,
  type Coupon,
  type CouponCartLine,
} from './coupons';
import { getProductById } from './products';

const base: Coupon = {
  id: '1', code: 'SAVE10', discount_type: 'percent', discount_value: 10,
  min_subtotal: null, max_uses: null, used_count: 0, active: true, expires_at: null,
};
const now = new Date('2026-07-15T00:00:00Z');

describe('normalizeCode', () => {
  it('trims and uppercases', () => expect(normalizeCode('  save10 ')).toBe('SAVE10'));
});

describe('parseCouponRow', () => {
  it('coerces string numerics from the DB to numbers', () => {
    const row = {
      id: 'abc', code: 'SAVE10', discount_type: 'percent', discount_value: '10',
      min_subtotal: '150', max_uses: 100, used_count: 3, active: true, expires_at: null,
    };
    const c = parseCouponRow(row);
    expect(c.discount_value).toBe(10);
    expect(c.min_subtotal).toBe(150);
    expect(c.used_count).toBe(3);
  });

  it('writes the end date the same way for a date object and for text', () => {
    const row = { id: 'abc', code: 'A', discount_type: 'fixed', discount_value: 1, used_count: 0, active: true };
    const iso = '2026-12-31T00:00:00.000Z';
    expect(parseCouponRow({ ...row, expires_at: new Date(iso) }).expires_at).toBe(iso);
    expect(parseCouponRow({ ...row, expires_at: '2026-12-31T00:00:00Z' }).expires_at).toBe(iso);
  });
});

describe('computeCouponDiscount', () => {
  it('percent rounds to whole shekels', () =>
    expect(computeCouponDiscount({ discount_type: 'percent', discount_value: 10 }, 315, 0)).toBe(32));
  it('fixed is flat', () =>
    expect(computeCouponDiscount({ discount_type: 'fixed', discount_value: 20 }, 315, 0)).toBe(20));
  it('clamps so product total never goes negative', () =>
    expect(computeCouponDiscount({ discount_type: 'fixed', discount_value: 500 }, 315, 45)).toBe(270));
  it('percent applies to the price after the bundle discount, not the subtotal', () =>
    // 630 - 85 = 545, 10% = 54.5 -> 55 (not 63, which would be 10% of the subtotal)
    expect(computeCouponDiscount({ discount_type: 'percent', discount_value: 10 }, 630, 85)).toBe(55));
  it('percent is zero once the bundle discount covers the whole subtotal', () =>
    expect(computeCouponDiscount({ discount_type: 'percent', discount_value: 10 }, 315, 315)).toBe(0));
  it('rounds a tiny percent up to a shekel rather than down to nothing', () =>
    // 1% of 30 is 0.3. Rounding that to 0 would make validateCoupon report a
    // perfectly good coupon as inapplicable.
    expect(computeCouponDiscount({ discount_type: 'percent', discount_value: 1 }, 30, 0)).toBe(1));
  it('does not invent a discount for a 0% coupon', () =>
    expect(computeCouponDiscount({ discount_type: 'percent', discount_value: 0 }, 315, 0)).toBe(0));
});

describe('validateCoupon', () => {
  it('rejects unknown code', () =>
    expect(validateCoupon(null, 100, 0, now).valid).toBe(false));
  it('rejects inactive', () =>
    expect(validateCoupon({ ...base, active: false }, 315, 0, now).valid).toBe(false));
  it('rejects expired', () =>
    expect(validateCoupon({ ...base, expires_at: '2026-07-14T00:00:00Z' }, 315, 0, now).valid).toBe(false));
  // The admin picks a day, stored as midnight UTC at its start. The coupon
  // works until that day ends in Israel.
  it.each([
    ['winter', '2026-12-31T00:00:00Z', '2026-12-31T21:59:00Z', '2026-12-31T22:00:00Z'],
    ['summer', '2026-08-31T00:00:00Z', '2026-08-31T20:59:00Z', '2026-08-31T21:00:00Z'],
  ])('lasts through the end date in Israel, in %s', (_season, expires_at, lastMinute, midnight) => {
    expect(validateCoupon({ ...base, expires_at }, 315, 0, new Date(lastMinute)).valid).toBe(true);
    expect(validateCoupon({ ...base, expires_at }, 315, 0, new Date(midnight)).message).toBe('תוקף הקופון פג');
  });
  it('rejects when used up', () =>
    expect(validateCoupon({ ...base, max_uses: 5, used_count: 5 }, 315, 0, now).valid).toBe(false));
  it('rejects below minimum', () =>
    expect(validateCoupon({ ...base, min_subtotal: 400 }, 315, 0, now).valid).toBe(false));
  // The minimum has to mean the same thing the discount applies to, otherwise a
  // coupon advertised as "over 300" is granted on a cart the customer pays 230 for.
  it('measures min_subtotal against the price after the bundle discount', () => {
    const r = validateCoupon({ ...base, min_subtotal: 300 }, 315, 85, now);
    expect(r.valid).toBe(false);
    expect(r.message).toBe('הקופון תקף בהזמנה מעל ₪300');
  });
  it('accepts when the post-bundle price clears the minimum', () =>
    expect(validateCoupon({ ...base, min_subtotal: 200 }, 315, 85, now).valid).toBe(true));
  it('reports a valid coupon as applicable even when the discount rounds to a shekel', () => {
    const r = validateCoupon({ ...base, discount_value: 1 }, 30, 0, now);
    expect(r.valid).toBe(true);
    expect(r.discount).toBe(1);
  });
  it('accepts a valid coupon and returns discount', () => {
    const r = validateCoupon(base, 315, 0, now);
    expect(r.valid).toBe(true);
    expect(r.discount).toBe(32);
    expect(r.code).toBe('SAVE10');
  });
  it('discounts the post-bundle price when a bundle is in the cart', () => {
    const r = validateCoupon(base, 630, 85, now);
    expect(r.valid).toBe(true);
    expect(r.discount).toBe(55);
  });
});

// Cart lines as both routes build them: price and exclusion from the catalog.
const line = (productId: string, quantity = 1): CouponCartLine => {
  const product = getProductById(productId)!;
  return { productId, price: product.price, quantity, excludeFromCoupons: product.excludeFromCoupons };
};
// A product flagged excludeFromCoupons (a book already sold at a sale price).
// No catalog product carries the flag right now, so these tests bring their own.
const EXCLUDED_ID = 'presale-book';
const excluded = (quantity = 1): CouponCartLine => ({ productId: EXCLUDED_ID, price: 120, quantity, excludeFromCoupons: true });
const TRILOGY = ['ai-book', 'encryption-book', 'algorithms-book'];
const WORKBOOKS = ['ai-workbook', 'encryption-workbook', 'algorithms-workbook'];
const EXCLUDED_MESSAGE = 'הקופון אינו חל על ספרים שכבר נמכרים במחיר מבצע';

describe('validateCouponForCart', () => {
  it('a percent coupon discounts only the coupon-eligible products', () => {
    // ai-book 75 + excluded 120: 10% of 75 = 7.5 -> 8, the excluded book is untouched.
    const r = validateCouponForCart(base, [line('ai-book'), excluded()], now);
    expect(r.valid).toBe(true);
    expect(r.discount).toBe(8);
  });

  it('a fixed coupon is capped by the eligible basis, not the whole cart', () => {
    // ai-workbook 30 + excluded 120: a 50 coupon can take at most the 30.
    const fixed: Coupon = { ...base, discount_type: 'fixed', discount_value: 50 };
    const r = validateCouponForCart(fixed, [line('ai-workbook'), excluded()], now);
    expect(r.valid).toBe(true);
    expect(r.discount).toBe(30);
  });

  it('measures min_subtotal against the eligible basis only, and says so', () => {
    // 75 eligible + 120 excluded = 195 cart, but only 75 counts toward a 150 minimum.
    const r = validateCouponForCart({ ...base, min_subtotal: 150 }, [line('ai-book'), excluded()], now);
    expect(r.valid).toBe(false);
    expect(r.message).toBe('הקופון תקף בהזמנה מעל ₪150, לא כולל ספרים במחיר מבצע');
  });

  it('keeps the plain min_subtotal message when nothing is excluded', () =>
    expect(validateCouponForCart({ ...base, min_subtotal: 150 }, [line('ai-book')], now).message)
      .toBe('הקופון תקף בהזמנה מעל ₪150'));

  it('rejects a cart holding only excluded products with the sale-price message', () => {
    const r = validateCouponForCart(base, [excluded(2)], now);
    expect(r).toEqual({ valid: false, discount: 0, code: null, message: EXCLUDED_MESSAGE });
  });

  it('still reports an unknown code as unknown on an excluded-only cart', () =>
    expect(validateCouponForCart(null, [excluded()], now).message).toBe('קוד קופון לא תקין'));

  it('applies the bundle discount before the coupon in a mixed cart', () => {
    // Researchers bundle: 225 + 90 - 45 = 270 eligible; 10% = 27. The excluded 120 is not.
    const cart = [...TRILOGY, ...WORKBOOKS].map((id) => line(id)).concat(excluded());
    const r = validateCouponForCart(base, cart, now);
    expect(r.valid).toBe(true);
    expect(r.discount).toBe(27);
  });

  it('CLUB10 on the trilogy book bundle plus an excluded book discounts the bundle only', () => {
    // Books bundle: 225 - 15 = 210; 10% = 21 (not 10% of 330 = 33).
    const club10: Coupon = { ...base, code: 'CLUB10' };
    const cart = TRILOGY.map((id) => line(id)).concat(excluded());
    const r = validateCouponForCart(club10, cart, now);
    expect(r).toEqual({ valid: true, discount: 21, code: 'CLUB10', message: 'הקופון הוחל' });
  });

  it('counts the riddles book toward a coupon like any other book', () => {
    // ai-book 75 + riddles 120 = 195; 10% = 19.5 -> 20.
    const r = validateCouponForCart(base, [line('ai-book'), line('riddles-book-1')], now);
    expect(r).toEqual({ valid: true, discount: 20, code: 'SAVE10', message: 'הקופון הוחל' });
  });

  it('matches validateCoupon on a cart with no excluded products', () => {
    // 2 of everything: 630, packed as expert + books bundle = 100 off.
    const cart = [...TRILOGY, ...WORKBOOKS].map((id) => line(id, 2));
    expect(validateCouponForCart(base, cart, now)).toEqual(validateCoupon(base, 630, 100, now));
  });
});

describe('parseCouponCartItems', () => {
  it('resolves price and exclusion from the catalog, ignoring client prices', () => {
    const catalog = (id: string) =>
      id === EXCLUDED_ID ? { id, name: 'ספר במבצע', price: 120, excludeFromCoupons: true } : getProductById(id);
    expect(parseCouponCartItems([{ productId: EXCLUDED_ID, quantity: 2, price: 1 }], catalog, now.getTime()))
      .toEqual([{ productId: EXCLUDED_ID, price: 120, quantity: 2, excludeFromCoupons: true }]);
  });
  it('drops an unknown (delisted) product, like the cart snapshot does', () =>
    expect(parseCouponCartItems([{ productId: 'nope', quantity: 1 }], getProductById, now.getTime())).toEqual([]));
  it('merges duplicate lines and caps the quantity like the cart snapshot does', () =>
    expect(parseCouponCartItems(
      [{ productId: 'ai-book', quantity: 60 }, { productId: 'ai-book', quantity: 60 }],
      getProductById,
      now.getTime()
    )).toEqual([{ productId: 'ai-book', price: 75, quantity: 99, excludeFromCoupons: false }]));
  it.each([0, -1, 1.5, 'x', null])('rejects quantity %s', (quantity) =>
    expect(parseCouponCartItems([{ productId: 'ai-book', quantity }], getProductById, now.getTime())).toBeNull());
  it('rejects a payload that is not an array', () =>
    expect(parseCouponCartItems({ productId: 'ai-book' }, getProductById, now.getTime())).toBeNull());
  it('rejects a non-object entry', () =>
    expect(parseCouponCartItems(['ai-book'], getProductById, now.getTime())).toBeNull());
});

describe('coupons during the Hanukkah sale', () => {
  const during = new Date('2026-12-07T12:00:00+02:00');
  const club = {
    id: '1', code: 'CLUB10', discount_type: 'percent' as const, discount_value: 10,
    min_subtotal: null, max_uses: null, used_count: 0, active: true, expires_at: null,
  };
  const lines = [{ productId: 'ai-book', price: 63, quantity: 1 }];

  it('rejects a valid coupon, so discounts never stack', () => {
    const result = validateCouponForCart(club, lines, during);
    expect(result.valid).toBe(false);
    expect(result.discount).toBe(0);
    expect(result.message).toContain('חנוכה');
  });

  it('accepts the same coupon once the sale is over', () => {
    const result = validateCouponForCart(club, lines, new Date('2026-12-16T00:00:00+02:00'));
    expect(result.valid).toBe(true);
  });

  it('still takes the coupon one second before the sale starts', () =>
    expect(validateCouponForCart(club, lines, new Date('2026-11-28T23:59:59+02:00')).valid).toBe(true));

  // Its launch price runs into the sale until 1.12, then the sale keeps coupons
  // off it, so it takes one again only when the sale ends.
  it('keeps coupons off the riddles book through its launch price and the sale', () => {
    const at = (iso: string) => {
      const now = new Date(iso);
      const lines = parseCouponCartItems([{ productId: 'riddles-book-1', quantity: 1 }], getProductById, now.getTime())!;
      return validateCouponForCart(club, lines, now);
    };
    expect(at('2026-11-30T12:00:00+02:00').valid).toBe(false);
    expect(at('2026-12-01T00:00:00+02:00').valid).toBe(false);
    expect(at('2026-12-16T00:00:00+02:00')).toEqual({ valid: true, discount: 12, code: 'CLUB10', message: 'הקופון הוחל' });
  });
});
