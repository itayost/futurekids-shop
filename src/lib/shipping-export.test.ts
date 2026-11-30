import { describe, expect, test } from 'vitest';
import {
  buildChitaCsv,
  contentsSummary,
  formatPhone,
  parseStreetAndHouse,
} from './shipping-export';
import type { PreorderLookup } from './preorder';
import type { ExportOrder, ExportOrderItem } from './shipping-export';

function item(productId: string, productName: string, quantity: number): ExportOrderItem {
  return { productId, productName, quantity, price: 0 };
}

describe('contentsSummary', () => {
  test('one book and one workbook of the same title', () => {
    const items = [
      item('algorithms-book', 'אלגוריתמים לילדים', 1),
      item('algorithms-workbook', 'חוברת פעילויות - אלגוריתמים', 1),
    ];
    expect(contentsSummary(items)).toBe('אלגו ס+ח');
  });

  test('quantities above one get a count prefix', () => {
    const items = [
      item('ai-book', 'בינה מלאכותית לילדים', 2),
      item('ai-workbook', 'חוברת פעילויות - בינה מלאכותית', 2),
    ];
    expect(contentsSummary(items)).toBe('בינה 2ס+2ח');
  });

  test('book only', () => {
    expect(contentsSummary([item('encryption-book', 'סודות ההצפנה לילדים', 1)])).toBe('הצפנה ס');
  });

  test('workbook only', () => {
    expect(contentsSummary([item('ai-workbook', 'חוברת פעילויות - בינה מלאכותית', 1)])).toBe(
      'בינה ח'
    );
  });

  test('multiple titles are comma separated', () => {
    const items = [
      item('ai-book', 'בינה מלאכותית לילדים', 1),
      item('encryption-book', 'סודות ההצפנה לילדים', 1),
      item('algorithms-book', 'אלגוריתמים לילדים', 1),
      item('ai-workbook', 'חוברת פעילויות - בינה מלאכותית', 1),
      item('encryption-workbook', 'חוברת פעילויות - סודות ההצפנה', 1),
      item('algorithms-workbook', 'חוברת פעילויות - אלגוריתמים', 1),
    ];
    expect(contentsSummary(items)).toBe('בינה ס+ח, הצפנה ס+ח, אלגו ס+ח');
  });

  test('unknown product falls back to its name', () => {
    const items = [item('mystery-book', 'ספר חדש', 1)];
    expect(contentsSummary(items)).toBe('ספר חדש ס');
  });

  test('the riddles book gets its packing shorthand, not the pre-order line name', () => {
    const items = [
      item('riddles-book-1', 'חידה! לכל המשפחה (רכישה מוקדמת - צפוי בנובמבר 2026)', 2),
      item('ai-book', 'בינה מלאכותית לילדים', 1),
    ];
    expect(contentsSummary(items)).toBe('חידה! 2ס, בינה ס');
  });

  test('empty items', () => {
    expect(contentsSummary([])).toBe('');
  });
});

// A fixed catalog, so these tests survive the book leaving pre-order.
const preorderCatalog: PreorderLookup = (id) =>
  id === 'riddles-book-1'
    ? { name: 'חידה! לכל המשפחה', preorder: { shipsBy: 'נובמבר 2026' } }
    : { name: id };
const RIDDLES_LINE = 'חידה! לכל המשפחה (רכישה מוקדמת - צפוי בנובמבר 2026)';

describe('formatPhone', () => {
  test('hyphenates a 10-digit mobile so Excel keeps the leading 0', () => {
    expect(formatPhone('0501234567')).toBe('050-1234567');
  });

  test('restores a leading 0 dropped upstream', () => {
    expect(formatPhone('501234567')).toBe('050-1234567');
  });

  test('converts +972 prefix to local format', () => {
    expect(formatPhone('+972501234567')).toBe('050-1234567');
  });

  test('hyphenates a 9-digit landline', () => {
    expect(formatPhone('031234567')).toBe('03-1234567');
  });

  test('strips existing separators before formatting', () => {
    expect(formatPhone('050-123 4567')).toBe('050-1234567');
  });

  test('leaves unrecognized values untouched', () => {
    expect(formatPhone('12')).toBe('12');
    expect(formatPhone('')).toBe('');
  });
});

describe('parseStreetAndHouse', () => {
  test('splits street and house number', () => {
    expect(parseStreetAndHouse('בני ברית 2')).toEqual({ street: 'בני ברית', house: '2' });
  });
});

describe('buildChitaCsv', () => {
  const order: ExportOrder = {
    id: '1',
    first_name: 'דנה',
    last_name: 'כהן',
    phone: '0501234567',
    address: 'הרצל 5',
    city: 'תל אביב',
    street: null,
    house_number: null,
    apartment: null,
    shipping_method: 'delivery',
    pickup_point_code: null,
    pickup_point_name: null,
    items: [
      item('algorithms-book', 'אלגוריתמים לילדים', 1),
      item('algorithms-workbook', 'חוברת פעילויות - אלגוריתמים', 1),
    ],
  };

  test('a pre-order-only order is left out until the book is released', () => {
    const preorderOnly: ExportOrder = { ...order, id: '2', items: [item('riddles-book-1', RIDDLES_LINE, 1)] };
    const csv = buildChitaCsv([preorderOnly, order], 'delivery', new Map(), { getProduct: preorderCatalog });
    const rows = csv.split('\r\n').filter(Boolean);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain('אלגו ס+ח');
  });

  test('a mixed order is held back whole, to ship as one parcel on release', () => {
    const mixed: ExportOrder = { ...order, id: '3', items: [...order.items, item('riddles-book-1', RIDDLES_LINE, 1)] };
    const rows = buildChitaCsv([mixed], 'delivery', new Map(), { getProduct: preorderCatalog }).split('\r\n').filter(Boolean);
    expect(rows).toHaveLength(1);
  });

  test('once released, a mixed order exports with every item in one row', () => {
    const mixed: ExportOrder = { ...order, items: [...order.items, item('riddles-book-1', RIDDLES_LINE, 1)] };
    const released: PreorderLookup = (id) => ({ name: id });
    const row = buildChitaCsv([mixed], 'delivery', new Map(), { getProduct: released }).split('\r\n')[1];
    expect(row).toContain('אלגו ס+ח, חידה! ס');
  });

  test('with pre-orders included, pre-order-only and mixed orders export with the riddles shorthand', () => {
    const preorderOnly: ExportOrder = { ...order, id: '2', items: [item('riddles-book-1', RIDDLES_LINE, 1)] };
    const mixed: ExportOrder = { ...order, id: '3', items: [...order.items, item('riddles-book-1', RIDDLES_LINE, 1)] };
    const csv = buildChitaCsv([order, preorderOnly, mixed], 'delivery', new Map(), {
      getProduct: preorderCatalog,
      includePreorders: true,
    });
    const rows = csv.split('\r\n').filter(Boolean);
    expect(rows).toHaveLength(4);
    expect(rows[1]).toMatch(/,אלגו ס\+ח$/);
    expect(rows[2]).toMatch(/,חידה! ס$/);
    expect(rows[3]).toContain('"אלגו ס+ח, חידה! ס"');
  });

  test('a payment test with only the test product is left out', () => {
    const testOrder: ExportOrder = { ...order, id: '4', items: [item('test-product', 'מוצר בדיקה (לא נשלח)', 1)] };
    const rows = buildChitaCsv([testOrder, order], 'delivery', new Map()).split('\r\n').filter(Boolean);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain('אלגו ס+ח');
  });

  test('an order with a real book next to the test product still ships', () => {
    const mixed: ExportOrder = { ...order, items: [...order.items, item('test-product', 'מוצר בדיקה (לא נשלח)', 1)] };
    const rows = buildChitaCsv([mixed], 'delivery', new Map()).split('\r\n').filter(Boolean);
    expect(rows).toHaveLength(2);
  });

  test('row carries formatted phone and detailed notes', () => {
    const csv = buildChitaCsv([order], 'delivery', new Map());
    const row = csv.split('\r\n')[1];
    expect(row).toContain('050-1234567');
    expect(row).toContain('אלגו ס+ח');
  });

  test('notes with several titles stay a single CSV field', () => {
    const multi: ExportOrder = {
      ...order,
      items: [
        item('ai-book', 'בינה מלאכותית לילדים', 1),
        item('algorithms-book', 'אלגוריתמים לילדים', 1),
      ],
    };
    const csv = buildChitaCsv([multi], 'delivery', new Map());
    const row = csv.split('\r\n')[1];
    expect(row).toContain('"בינה ס, אלגו ס"');
  });

  // Field indexes after splitting a row on ',^,':
  // 0 שם, 1 קוד ישוב, 2 שם ישוב, 3 קוד רחוב, 4 שם רחוב, 5 בית, 6 כניסה,
  // 7 קומה, 8 דירה, 9 טלפון ראשי, ...
  const rowFields = (csv: string) => csv.split('\r\n')[1].split(',^,');

  test('structured address columns win over parsing the free text', () => {
    const structured: ExportOrder = {
      ...order,
      street: 'שדרות בן גוריון',
      house_number: '12א',
      apartment: '3',
      address: 'שדרות בן גוריון 12א דירה 3',
    };
    const fields = rowFields(buildChitaCsv([structured], 'delivery', new Map()));
    expect(fields[4]).toBe('שדרות בן גוריון');
    expect(fields[5]).toBe('12א');
    expect(fields[8]).toBe('3');
  });

  test('legacy order without structured columns falls back to parsing', () => {
    const fields = rowFields(buildChitaCsv([order], 'delivery', new Map()));
    expect(fields[4]).toBe('הרצל');
    expect(fields[5]).toBe('5');
    expect(fields[8]).toBe('');
  });

  test('apartment stays empty when not provided', () => {
    const structured: ExportOrder = {
      ...order,
      street: 'הרצל',
      house_number: '5',
      apartment: null,
    };
    const fields = rowFields(buildChitaCsv([structured], 'delivery', new Map()));
    expect(fields[8]).toBe('');
  });

  test('pickup-point rows ignore the customer apartment', () => {
    const pickup: ExportOrder = {
      ...order,
      shipping_method: 'pickup-point',
      pickup_point_code: 'CH1',
      pickup_point_name: 'סופר שכונתי',
      apartment: '7',
    };
    const point = {
      code: 'CH1',
      name: 'סופר שכונתי',
      city: 'חולון',
      street: 'סוקולוב',
      house: '18',
      remarks: '',
      latitude: '',
      longitude: '',
    };
    const fields = rowFields(
      buildChitaCsv([pickup], 'pickup-point', new Map([['CH1', point]]))
    );
    expect(fields[2]).toBe('חולון');
    expect(fields[4]).toBe('סוקולוב');
    expect(fields[5]).toBe('18');
    expect(fields[8]).toBe('');
  });
});
