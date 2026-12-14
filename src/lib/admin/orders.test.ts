import { describe, expect, test } from 'vitest';
import { countOrders, ordersInFilter, searchOrders, shippingQueue, type AdminOrder } from './orders';

function order(id: string, over: Partial<AdminOrder> = {}): AdminOrder {
  return {
    id,
    email: `${id}@example.com`,
    first_name: 'דנה',
    last_name: 'כהן',
    phone: '0500000034',
    address: 'רחוב הדוגמה 1',
    city: 'רמת גן',
    status: 'PAID',
    total: 89,
    created_at: '2026-12-14T09:41:00.000Z',
    paid_at: null,
    shipped_at: null,
    exported_at: null,
    shipping_method: 'delivery',
    shipping_cost: 0,
    pickup_point_code: null,
    pickup_point_name: null,
    bundle_discount: null,
    bundle_name: null,
    coupon_code: null,
    coupon_discount: null,
    items: [{ id: `${id}-1`, productId: 'ai-book', productName: 'בינה מלאכותית לילדים', quantity: 1, price: 89 }],
    ...over,
  };
}

const ids = (orders: AdminOrder[]) => orders.map((o) => o.id);
const BOOK = { name: 'ספר חדש', preorder: { shipsBy: 'ינואר 2027' } };
const getProduct = (id: string) => (id === 'new-book' ? BOOK : { name: id });
const waiting = (id: string, over: Partial<AdminOrder> = {}) =>
  order(id, { items: [{ id: `${id}-1`, productId: 'new-book', productName: 'ספר חדש', quantity: 1, price: 89 }], ...over });

describe('filters', () => {
  const all = [
    order('paid'),
    order('pending', { status: 'PENDING' }),
    order('sent-early', { status: 'SHIPPED', shipped_at: '2026-12-10T08:00:00.000Z' }),
    order('sent-late', { status: 'SHIPPED', shipped_at: '2026-12-13T08:00:00.000Z', created_at: '2026-12-01T08:00:00.000Z' }),
    order('delivered', { status: 'DELIVERED', created_at: '2026-11-01T08:00:00.000Z' }),
    order('cancelled', { status: 'CANCELLED' }),
  ];

  test('counts what each filter shows', () => {
    expect(countOrders(all)).toEqual({ ready: 1, unpaid: 1, sent: 3, all: 6 });
  });

  test('lists sent orders by the day they were sent, newest first', () => {
    expect(ids(ordersInFilter(all, 'sent'))).toEqual(['sent-late', 'sent-early', 'delivered']);
  });

  test('keeps a cancelled order only under everything', () => {
    expect(ids(ordersInFilter(all, 'all'))).toContain('cancelled');
    for (const filter of ['ready', 'unpaid', 'sent'] as const) {
      expect(ids(ordersInFilter(all, filter))).not.toContain('cancelled');
    }
  });
});

describe('searchOrders', () => {
  const all = [
    order('a', { status: 'SHIPPED' }),
    order('b', { first_name: 'Yoav', last_name: 'לוי', email: 'YOAV@example.com', phone: '+972 52-000-0118', city: 'חיפה' }),
  ];

  test('finds by full name, email in any case and city', () => {
    expect(ids(searchOrders(all, 'דנה כהן'))).toEqual(['a']);
    expect(ids(searchOrders(all, 'yoav@EXAMPLE'))).toEqual(['b']);
    expect(ids(searchOrders(all, 'חיפה'))).toEqual(['b']);
  });

  test('finds a phone however either side writes it', () => {
    expect(ids(searchOrders(all, '050-000-0034'))).toEqual(['a']);
    expect(ids(searchOrders(all, '0520000118'))).toEqual(['b']);
    expect(ids(searchOrders(all, '+972520000118'))).toEqual(['b']);
  });

  test('finds by the order number shown on the order page', () => {
    expect(ids(searchOrders([order('a1b2c3d4-1111'), order('ffff0000-2222')], 'A1B2C3D4'))).toEqual(['a1b2c3d4-1111']);
  });

  test('does not match every phone when the text has only a stray digit', () => {
    expect(searchOrders(all, 'רחוב 5')).toEqual([]);
  });

  test('returns nothing for blank text', () => {
    expect(searchOrders(all, '   ')).toEqual([]);
  });
});

describe('shippingQueue', () => {
  test('splits paid orders by shipping type and ignores the rest', () => {
    const queue = shippingQueue([order('home'), order('point', { shipping_method: 'pickup-point' }), order('sent', { status: 'SHIPPED' })]);
    expect(ids(queue.fresh.delivery)).toEqual(['home']);
    expect(ids(queue.fresh['pickup-point'])).toEqual(['point']);
    expect(queue.readyCount).toBe(2);
    expect(queue.filesAt).toBeNull();
  });

  test('keeps an order that came in after the download apart from the files', () => {
    const queue = shippingQueue([
      order('new'),
      order('first', { exported_at: '2026-12-14T09:00:00.000Z' }),
      order('second', { exported_at: '2026-12-14T09:50:00.000Z', shipping_method: 'pickup-point' }),
    ]);
    expect(ids(queue.fresh.delivery)).toEqual(['new']);
    expect(ids(queue.inFiles.delivery)).toEqual(['first']);
    expect(ids(queue.inFiles['pickup-point'])).toEqual(['second']);
    expect(queue.filesAt).toBe('2026-12-14T09:50:00.000Z');
    expect(queue.readyCount).toBe(3);
  });

  test('tells the last file of each type from the ones before it', () => {
    const queue = shippingQueue([
      order('monday', { exported_at: '2026-12-13T09:00:00.000Z' }),
      order('today', { exported_at: '2026-12-14T09:00:00.000Z' }),
      order('point', { exported_at: '2026-12-13T09:00:00.000Z', shipping_method: 'pickup-point' }),
    ]);
    expect(ids(queue.inFiles.delivery)).toEqual(['monday', 'today']);
    expect(ids(queue.lastFiles.delivery)).toEqual(['today']);
    expect(ids(queue.lastFiles['pickup-point'])).toEqual(['point']);
  });

  test('holds an order that waits for its book until it is asked for', () => {
    const all = [order('home'), waiting('held')];
    const closed = shippingQueue(all, { getProduct });
    expect(ids(closed.held)).toEqual(['held']);
    expect(closed.readyCount).toBe(1);

    const open = shippingQueue(all, { includePreorders: true, getProduct });
    expect(ids(open.fresh.delivery)).toEqual(['home', 'held']);
    expect(ids(open.held)).toEqual(['held']);
  });

  test('treats a pre-order that is already in a file as ready', () => {
    const queue = shippingQueue([waiting('held', { exported_at: '2026-12-14T09:00:00.000Z' })], { getProduct });
    expect(ids(queue.inFiles.delivery)).toEqual(['held']);
    expect(queue.held).toEqual([]);
    expect(queue.readyCount).toBe(1);
  });

  test('keeps an old order without a shipping method in sight', () => {
    const queue = shippingQueue([order('old', { shipping_method: null })]);
    expect(ids(queue.other)).toEqual(['old']);
    expect(queue.readyCount).toBe(1);
  });
});
