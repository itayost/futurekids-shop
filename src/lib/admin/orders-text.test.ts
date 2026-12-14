import { describe, expect, test } from 'vitest';
import {
  contactLinks,
  displayPhone,
  formatMoney,
  formatWhen,
  itemsText,
  ordersCount,
  placeText,
  queueText,
  shippingText,
  statusLabel,
} from './orders-text';

// 14.12.2026, 12:00 in Israel.
const NOW = new Date('2026-12-14T10:00:00.000Z');

describe('formatWhen', () => {
  test('says today and yesterday by the Israeli day, with the hour', () => {
    expect(formatWhen('2026-12-14T09:41:00.000Z', NOW)).toBe('היום, 11:41');
    expect(formatWhen('2026-12-13T19:05:00.000Z', NOW)).toBe('אתמול, 21:05');
    // 23:30 UTC on the 13th is already the 14th in Israel.
    expect(formatWhen('2026-12-13T23:30:00.000Z', NOW)).toBe('היום, 1:30');
  });

  test('gives a date for anything older, with the year only when it differs', () => {
    expect(formatWhen('2026-12-02T09:00:00.000Z', NOW)).toBe('2.12');
    expect(formatWhen('2025-12-30T09:00:00.000Z', NOW)).toBe('30.12.2025');
  });

  test('can leave the hour out, or keep it on an old date', () => {
    expect(formatWhen('2026-12-14T09:41:00.000Z', NOW, 'never')).toBe('היום');
    expect(formatWhen('2026-12-02T09:00:00.000Z', NOW, 'always')).toBe('2.12, 11:00');
  });

  test('returns nothing for a missing or broken date', () => {
    expect(formatWhen(null, NOW)).toBe('');
    expect(formatWhen('nope', NOW)).toBe('');
  });
});

describe('statusLabel', () => {
  test('reads as a state, with the day an order was sent', () => {
    expect(statusLabel({ status: 'PAID', shipped_at: null }, NOW)).toBe('שולמה, מחכה לשליחה');
    expect(statusLabel({ status: 'SHIPPED', shipped_at: '2026-12-14T08:00:00.000Z' }, NOW)).toBe('נשלחה היום');
    expect(statusLabel({ status: 'SHIPPED', shipped_at: '2026-12-03T08:00:00.000Z' }, NOW)).toBe('נשלחה 3.12');
    expect(statusLabel({ status: 'SHIPPED', shipped_at: null }, NOW)).toBe('נשלחה');
    expect(statusLabel({ status: 'PENDING', shipped_at: null }, NOW)).toBe('לא שולמה');
    expect(statusLabel({ status: 'DELIVERED', shipped_at: '2026-12-03T08:00:00.000Z' }, NOW)).toBe('נמסרה');
    expect(statusLabel({ status: 'CANCELLED', shipped_at: null }, NOW)).toBe('בוטלה');
  });
});

test('ordersCount handles one and many', () => {
  expect(ordersCount(1)).toBe('הזמנה אחת');
  expect(ordersCount(3)).toBe('3 הזמנות');
});

describe('queueText', () => {
  test('says where the ready orders go', () => {
    expect(queueText({ delivery: 2, 'pickup-point': 1, other: 0 })).toBe('2 עד הבית, אחת לנקודת חלוקה.');
    expect(queueText({ delivery: 1, 'pickup-point': 0, other: 0 })).toBe('עד הבית.');
    expect(queueText({ delivery: 0, 'pickup-point': 3, other: 0 })).toBe('כולן לנקודות חלוקה.');
    expect(queueText({ delivery: 2, 'pickup-point': 0, other: 1 })).toBe('2 עד הבית, אחת בלי דרך משלוח.');
  });
});

test('itemsText lists titles and counts copies', () => {
  expect(
    itemsText([
      { productName: 'חידה! לכל המשפחה', quantity: 2 },
      { productName: 'סודות ההצפנה', quantity: 1 },
    ])
  ).toBe('חידה! לכל המשפחה, 2\u00a0עותקים, סודות ההצפנה');
  expect(itemsText([])).toBe('אין פריטים רשומים');
});

test('shippingText names the way and the city', () => {
  expect(shippingText({ shipping_method: 'delivery', city: 'רמת גן' })).toBe('עד הבית, רמת גן');
  expect(shippingText({ shipping_method: 'pickup-point', city: 'חיפה' })).toBe('נקודת חלוקה, חיפה');
  expect(shippingText({ shipping_method: null, city: '' })).toBe('בלי דרך משלוח');
});

describe('placeText', () => {
  const home = { shipping_method: 'delivery', address: 'רחוב הדוגמה 1', city: 'רמת גן', pickup_point_name: null };
  test('gives the full address', () => {
    expect(placeText(home)).toBe('רחוב הדוגמה 1, רמת גן');
  });
  test('names the pickup point once', () => {
    const point = { ...home, shipping_method: 'pickup-point', city: 'חיפה', pickup_point_name: 'סופר הדוגמה' };
    expect(placeText({ ...point, address: 'סופר הדוגמה - הרצל 5' })).toBe('סופר הדוגמה - הרצל 5, חיפה');
    expect(placeText({ ...point, address: 'הרצל 5' })).toBe('סופר הדוגמה, הרצל 5, חיפה');
  });
  test('says when there is no address', () => {
    expect(placeText({ ...home, address: '', city: '' })).toBe('אין כתובת רשומה');
  });
});

test('formatMoney accepts numbers and database strings', () => {
  expect(formatMoney(89)).toBe('89 ₪');
  expect(formatMoney('89.00')).toBe('89 ₪');
  expect(formatMoney('89.5')).toBe('89.50 ₪');
  expect(formatMoney(null)).toBe('');
});

test('displayPhone groups an Israeli number and leaves others alone', () => {
  expect(displayPhone('0500000034')).toBe('050-000-0034');
  expect(displayPhone('+972 50 0000034')).toBe('050-000-0034');
  expect(displayPhone('031234567')).toBe('03-123-4567');
  expect(displayPhone('12')).toBe('12');
});

describe('contactLinks', () => {
  test('builds a call, a WhatsApp chat and a mail', () => {
    expect(contactLinks({ phone: '050-0000034', email: 'dana@example.com' })).toEqual({
      call: 'tel:0500000034',
      whatsapp: 'https://wa.me/972500000034',
      mail: 'mailto:dana@example.com',
    });
  });

  test('offers no WhatsApp for a number that cannot have one', () => {
    expect(contactLinks({ phone: '03-1234567', email: '' })).toEqual({ call: 'tel:031234567', whatsapp: null, mail: null });
  });
});
