import { describe, expect, it } from 'vitest';
import type { Coupon } from '@/lib/coupons';
import {
  conditionText,
  couponState,
  discountText,
  formOf,
  limitsText,
  readCode,
  readTerms,
  untilText,
  usedText,
} from './coupons';

const coupon = (over: Partial<Coupon> = {}): Coupon => ({
  id: 'c1',
  code: 'WELCOME',
  discount_type: 'fixed',
  discount_value: 20,
  min_subtotal: 150,
  max_uses: 100,
  used_count: 31,
  active: true,
  expires_at: '2026-12-31T00:00:00.000Z',
  ...over,
});
const now = new Date('2026-12-14T10:00:00Z');
const typed = (over: Record<string, unknown> = {}) => ({
  discount_type: 'percent',
  discount_value: '10',
  min_subtotal: '',
  max_uses: '',
  expires_at: '',
  ...over,
});

describe('couponState', () => {
  it('is on or off while the coupon can still be used', () => {
    expect(couponState(coupon(), now)).toBe('on');
    expect(couponState(coupon({ active: false }), now)).toBe('off');
    expect(couponState(coupon({ expires_at: null, max_uses: null }), now)).toBe('on');
  });

  it('is over after its last day or its last use, also when it is on', () => {
    expect(couponState(coupon(), new Date('2026-12-31T21:00:00Z'))).toBe('on');
    expect(couponState(coupon(), new Date('2027-01-01T10:00:00Z'))).toBe('over');
    expect(couponState(coupon({ used_count: 100 }), now)).toBe('over');
  });
});

describe('what the owner reads', () => {
  it('says what it gives and when', () => {
    expect(discountText(coupon())).toBe('20 ₪ הנחה');
    expect(discountText(coupon({ discount_type: 'percent', discount_value: 10 }))).toBe('10% הנחה');
    expect(conditionText(coupon())).toBe('מעל 150 ₪');
    expect(conditionText(coupon({ min_subtotal: null }))).toBe('');
  });

  it('says how much of it was used', () => {
    expect(usedText(coupon())).toBe('נוצל 31 מתוך 100');
    expect(usedText(coupon({ used_count: 0 }))).toBe('עוד לא נוצל, אפשר 100 פעמים');
    expect(usedText(coupon({ used_count: 0, max_uses: 1 }))).toBe('עוד לא נוצל, אפשר פעם אחת');
    expect(usedText(coupon({ max_uses: null }))).toBe('נוצל 31 פעמים');
    expect(usedText(coupon({ max_uses: null, used_count: 1 }))).toBe('נוצל פעם אחת');
    expect(usedText(coupon({ max_uses: null, used_count: 2 }))).toBe('נוצל פעמיים');
    expect(usedText(coupon({ max_uses: null, used_count: 0 }))).toBe('עוד לא נוצל');
  });

  it('says its last day, with the year when it is another one', () => {
    expect(untilText(coupon(), now)).toBe('עד 31.12 כולל');
    expect(untilText(coupon({ expires_at: '2027-02-05T00:00:00.000Z' }), now)).toBe('עד 5.2.2027 כולל');
    expect(untilText(coupon({ expires_at: null }), now)).toBe('');
  });

  it('sums the limits up for the form', () => {
    expect(limitsText({ min_subtotal: 150, max_uses: 100, expires_at: '2026-12-31' })).toBe(
      ', בהזמנה מעל 150 ₪, עד 31.12.2026 כולל, ל-100 השימושים הראשונים'
    );
    expect(limitsText({ min_subtotal: null, max_uses: 1, expires_at: null })).toBe(', לשימוש אחד בלבד');
    expect(limitsText({ min_subtotal: null, max_uses: null, expires_at: null })).toBe('');
  });
});

describe('readCode', () => {
  it('takes letters in English and numbers, in capitals', () => {
    expect(readCode(' gift10 ')).toEqual({ ok: true, code: 'GIFT10' });
    expect(readCode('SUMMER-15')).toEqual({ ok: true, code: 'SUMMER-15' });
  });

  it.each(['', '  ', 'GIFT 10', 'חנוכה', undefined, 5, 'A'.repeat(41)])('refuses %j', (text) => {
    expect(readCode(text)).toMatchObject({ ok: false, error: expect.any(String) });
  });
});

describe('readTerms', () => {
  it('reads what was typed, where empty means no limit', () => {
    expect(readTerms(typed())).toEqual({
      ok: true,
      terms: { discount_type: 'percent', discount_value: 10, min_subtotal: null, max_uses: null, expires_at: null },
    });
    expect(readTerms(typed({ discount_type: 'fixed', discount_value: ' 12.5 ', min_subtotal: '150', max_uses: '100', expires_at: '2026-12-31' }))).toEqual({
      ok: true,
      terms: { discount_type: 'fixed', discount_value: 12.5, min_subtotal: 150, max_uses: 100, expires_at: '2026-12-31' },
    });
  });

  it('also reads numbers', () => {
    expect(readTerms(typed({ discount_value: 10, min_subtotal: null, max_uses: 3, expires_at: null }))).toMatchObject({
      ok: true,
      terms: { discount_value: 10, max_uses: 3 },
    });
  });

  it.each([
    ['discount_value', ''],
    ['discount_value', '0'],
    ['discount_value', '-5'],
    ['discount_value', 'עשר'],
    ['discount_value', '101'],
    ['discount_value', true],
    ['min_subtotal', '-1'],
    ['min_subtotal', '1e3'],
    ['max_uses', '1.5'],
    ['max_uses', '0'],
    ['max_uses', '9999999999'],
    ['expires_at', '31.12.2026'],
    ['expires_at', '2026-02-30'],
    ['discount_type', 'free'],
  ])('refuses %s of %j, at that field', (field, value) => {
    const read = readTerms(typed({ [field]: value }));
    expect(read.ok).toBe(false);
    expect(Object.keys((read as { errors: object }).errors)).toEqual([field]);
  });

  it('reports every field that is wrong at once', () => {
    const read = readTerms(typed({ discount_value: '', max_uses: 'x' }));
    expect(Object.keys((read as { errors: object }).errors)).toEqual(['discount_value', 'max_uses']);
  });

  it('allows more than 100 when it is shekels', () => {
    expect(readTerms(typed({ discount_type: 'fixed', discount_value: '150' })).ok).toBe(true);
  });

  it.each([null, undefined, 'text', 5])('refuses a body that is %j', (body) => {
    expect(readTerms(body).ok).toBe(false);
  });
});

describe('formOf', () => {
  it('fills the form with a coupon, and reads back the same terms', () => {
    const form = formOf(coupon());
    expect(form).toEqual({ discount_type: 'fixed', discount_value: '20', min_subtotal: '150', max_uses: '100', expires_at: '2026-12-31' });
    expect(readTerms(form)).toMatchObject({ ok: true, terms: { expires_at: '2026-12-31', discount_value: 20 } });
    expect(formOf(coupon({ min_subtotal: null, max_uses: null, expires_at: null }))).toMatchObject({ min_subtotal: '', max_uses: '', expires_at: '' });
  });
});
