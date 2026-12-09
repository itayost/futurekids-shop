import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IssuedReceipt } from './icount';

interface Row {
  id: string;
  status: string;
  email: string;
  total: string;
  created_at: Date;
  icount_doc_id: string | null;
  shipping_method: string | null;
  pickup_point_code: string | null;
  city: string | null;
  address: string | null;
  street: string | null;
  house_number: string | null;
  apartment: string | null;
}

// A small in-memory orders table that answers the statements the module runs.
const db = vi.hoisted(() => ({ orders: new Map<string, Row>(), uniqueViolation: false }));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    if (text.includes('UPDATE orders')) {
      // The unique index on claimed receipts refusing a concurrent claim.
      if (db.uniqueViolation) throw Object.assign(new Error('duplicate key value'), { code: '23505' });
      const [ref, id] = [values[0] as string, values[1] as string];
      const order = db.orders.get(id);
      const claimed = [...db.orders.values()].some((o) => o.id !== id && o.icount_doc_id === ref);
      if (!order || order.status !== 'PENDING' || claimed) return [];
      db.orders.set(id, { ...order, status: 'PAID', icount_doc_id: ref });
      return [{ id }];
    }
    // Other pending orders of the same buyer and total that the receipt could pay.
    if (text.includes('LOWER(email)')) {
      const [id, email, total, from, to] = values as [string, string, string, Date, Date];
      return [...db.orders.values()].filter(
        (o) =>
          o.id !== id &&
          o.status === 'PENDING' &&
          o.email.toLowerCase() === email.toLowerCase() &&
          Number(o.total) === Number(total) &&
          o.created_at >= from &&
          o.created_at <= to
      );
    }
    if (text.includes('FROM orders')) {
      const order = db.orders.get(values[0] as string);
      return order ? [order] : [];
    }
    throw new Error(`unexpected statement: ${text}`);
  },
}));

import {
  confirmOrderPayment,
  MAX_ORDER_AGE_MS,
  RECEIPT_CLOCK_SKEW_MS,
  RECEIPT_MAX_DELAY_MS,
} from './payment-confirmation';

const CREATED = new Date('2026-12-07T20:00:00Z');
const NOW = new Date(CREATED.getTime() + 5 * 60_000);
const AFTER = CREATED.getTime() + 90_000;

function order(overrides: Partial<Row> = {}): Row {
  return {
    id: 'order-1',
    status: 'PENDING',
    email: 'Buyer@Example.com',
    total: '149.50',
    created_at: CREATED,
    icount_doc_id: 'sale-uniqid-1',
    shipping_method: 'delivery',
    pickup_point_code: null,
    city: 'Tel Aviv',
    address: 'Main 1',
    street: 'Main',
    house_number: '1',
    apartment: null,
    ...overrides,
  };
}

function receipt(overrides: Partial<IssuedReceipt> = {}): IssuedReceipt {
  return {
    doctype: 'invrec',
    docnum: '1042',
    clientId: '311',
    total: 149.5,
    issuedAt: AFTER,
    cancelled: false,
    ...overrides,
  };
}

let searches: Array<{ from: Date; to: Date }>;
let clientLookups: string[];

// iCount's client records: the buyer's, as iCount stores it.
const BUYER_CLIENTS: Record<string, string | null> = { '311': 'buyer@example.com ' };

function lookup(receipts: IssuedReceipt[], clients: Record<string, string | null> = BUYER_CLIENTS) {
  return {
    findReceipts: async (from: Date, to: Date) => {
      searches.push({ from, to });
      return receipts;
    },
    clientEmail: async (clientId: string) => {
      clientLookups.push(clientId);
      return clients[clientId] ?? null;
    },
  };
}

beforeEach(() => {
  db.orders.clear();
  db.uniqueViolation = false;
  searches = [];
  clientLookups = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('confirmOrderPayment', () => {
  it('marks a pending order paid when iCount issued a receipt for its total after it was placed', async () => {
    db.orders.set('order-1', order());

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'confirmed', receipt: 'invrec:1042' });
    expect(db.orders.get('order-1')).toMatchObject({ status: 'PAID', icount_doc_id: 'invrec:1042' });
  });

  it("asks iCount for the receipts issued while the order's sale link was valid", async () => {
    db.orders.set('order-1', order());

    await confirmOrderPayment('order-1', lookup([]));

    expect(searches).toEqual([
      {
        from: new Date(CREATED.getTime() - RECEIPT_CLOCK_SKEW_MS),
        to: new Date(CREATED.getTime() + RECEIPT_MAX_DELAY_MS + RECEIPT_CLOCK_SKEW_MS),
      },
    ]);
  });

  // Same total, same hour, someone else's payment.
  it('ignores a receipt issued to a different buyer', async () => {
    db.orders.set('order-1', order());

    const result = await confirmOrderPayment('order-1', lookup([receipt({ clientId: '400' })], { '400': 'other@example.com' }));

    expect(result).toEqual({ kind: 'unconfirmed' });
    expect(db.orders.get('order-1')?.status).toBe('PENDING');
  });

  it("ignores a receipt whose iCount client has no email", async () => {
    db.orders.set('order-1', order());

    const result = await confirmOrderPayment('order-1', lookup([receipt()], { '311': null }));

    expect(result).toEqual({ kind: 'unconfirmed' });
  });

  it("only looks up the buyer of receipts that match the order's total", async () => {
    db.orders.set('order-1', order());

    await confirmOrderPayment('order-1', lookup([receipt({ clientId: '400', total: 1 }), receipt()]));

    expect(clientLookups).toEqual(['311']);
  });

  it('confirms with the receipt of the right buyer when another buyer paid the same total', async () => {
    db.orders.set('order-1', order());

    const result = await confirmOrderPayment(
      'order-1',
      lookup([receipt({ docnum: '1041', clientId: '400', issuedAt: AFTER - 1000 }), receipt()], {
        ...BUYER_CLIENTS,
        '400': 'other@example.com',
      })
    );

    expect(result).toEqual({ kind: 'confirmed', receipt: 'invrec:1042' });
  });

  it('leaves the order pending when iCount has no receipt for it', async () => {
    db.orders.set('order-1', order());

    const result = await confirmOrderPayment('order-1', lookup([]));

    expect(result).toEqual({ kind: 'unconfirmed' });
    expect(db.orders.get('order-1')?.status).toBe('PENDING');
  });

  it('ignores a receipt for a different amount', async () => {
    db.orders.set('order-1', order());

    const result = await confirmOrderPayment('order-1', lookup([receipt({ total: 1 })]));

    expect(result).toEqual({ kind: 'unconfirmed' });
  });

  it('ignores a cancelled receipt', async () => {
    db.orders.set('order-1', order());

    const result = await confirmOrderPayment('order-1', lookup([receipt({ cancelled: true })]));

    expect(result).toEqual({ kind: 'unconfirmed' });
  });

  it('ignores a receipt issued before the order was placed', async () => {
    db.orders.set('order-1', order());
    const before = CREATED.getTime() - RECEIPT_CLOCK_SKEW_MS - 1000;

    const result = await confirmOrderPayment('order-1', lookup([receipt({ issuedAt: before })]));

    expect(result).toEqual({ kind: 'unconfirmed' });
  });

  // One payment confirms one order: a second unpaid order with the same email
  // and total cannot ride on the first order's receipt.
  it('never uses a receipt another order already claimed', async () => {
    db.orders.set('order-1', order({ status: 'PAID', icount_doc_id: 'invrec:1042' }));
    db.orders.set('order-2', order({ id: 'order-2', icount_doc_id: 'sale-uniqid-2' }));

    const result = await confirmOrderPayment('order-2', lookup([receipt()]));

    expect(result).toEqual({ kind: 'unconfirmed' });
    expect(db.orders.get('order-2')?.status).toBe('PENDING');
  });

  it('uses the next matching receipt when the first is already claimed', async () => {
    db.orders.set('order-1', order({ status: 'PAID', icount_doc_id: 'invrec:1042' }));
    db.orders.set('order-2', order({ id: 'order-2' }));

    const result = await confirmOrderPayment(
      'order-2',
      lookup([receipt({ docnum: '1043', issuedAt: AFTER + 5000 }), receipt()])
    );

    expect(result).toEqual({ kind: 'confirmed', receipt: 'invrec:1043' });
  });

  it('reports an order that is already paid without asking iCount', async () => {
    db.orders.set('order-1', order({ status: 'PAID' }));

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'already_paid' });
    expect(searches).toEqual([]);
  });

  it('reports an unknown order without asking iCount', async () => {
    const result = await confirmOrderPayment('missing', lookup([receipt()]));

    expect(result).toEqual({ kind: 'not_found' });
    expect(searches).toEqual([]);
  });

  // The sale link expires two hours after checkout, so a later receipt paid
  // for something else.
  it('ignores a receipt issued long after the order was placed', async () => {
    db.orders.set('order-1', order());
    const late = CREATED.getTime() + RECEIPT_MAX_DELAY_MS + RECEIPT_CLOCK_SKEW_MS + 1000;

    const result = await confirmOrderPayment('order-1', lookup([receipt({ issuedAt: late })]));

    expect(result).toEqual({ kind: 'unconfirmed' });
  });

  it('only counts the tax invoice receipts the payment page issues', async () => {
    db.orders.set('order-1', order());

    const result = await confirmOrderPayment('order-1', lookup([receipt({ doctype: 'offer' })]));

    expect(result).toEqual({ kind: 'unconfirmed' });
  });

  // Checkout stores iCount's sale id on every order it sends to payment.
  it('refuses an order that never went through checkout, without asking iCount', async () => {
    db.orders.set('order-1', order({ icount_doc_id: null }));

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'unconfirmed' });
    expect(searches).toEqual([]);
  });

  it('stops checking an order after a day, without asking iCount', async () => {
    db.orders.set('order-1', order());
    vi.setSystemTime(new Date(CREATED.getTime() + MAX_ORDER_AGE_MS + 1000));

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'unconfirmed' });
    expect(searches).toEqual([]);
  });

  // Two orders claiming the same receipt at the same moment: the database's
  // unique index lets one through and refuses the other.
  it('treats a refused duplicate claim as a lost claim', async () => {
    db.orders.set('order-1', order());
    db.uniqueViolation = true;

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'unconfirmed' });
  });

  // Two pending orders with the same email and total, both placed before the
  // receipt: the receipt alone cannot say which one was paid. The shop decides.
  it('leaves the order for the shop when another pending order for the same buyer and total ships elsewhere', async () => {
    db.orders.set('order-1', order());
    db.orders.set(
      'order-2',
      order({ id: 'order-2', icount_doc_id: 'sale-uniqid-2', created_at: new Date(CREATED.getTime() + 30_000), city: 'Haifa', address: 'Sea 9', street: 'Sea', house_number: '9' })
    );

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'unconfirmed' });
    expect(db.orders.get('order-1')?.status).toBe('PENDING');
    expect(db.orders.get('order-2')?.status).toBe('PENDING');
    // The log names the orders and the receipt for the shop, and nothing about the buyer.
    expect(warn).toHaveBeenCalledWith(expect.any(String), { receipt: 'invrec:1042', orderIds: ['order-1', 'order-2'] });
    expect(JSON.stringify(warn.mock.calls).toLowerCase()).not.toContain('buyer@example.com');
    warn.mockRestore();
  });

  it('treats a different pickup point as shipping elsewhere', async () => {
    const pickup = { shipping_method: 'pickup-point', city: null, address: null, street: null, house_number: null };
    db.orders.set('order-1', order({ ...pickup, pickup_point_code: 'P-100' }));
    db.orders.set('order-2', order({ ...pickup, id: 'order-2', icount_doc_id: 'sale-uniqid-2', pickup_point_code: 'P-200' }));

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'unconfirmed' });
  });

  // A buyer who went back and checked out again: same buyer, same place.
  it('still confirms when the other pending order ships to the same place', async () => {
    db.orders.set('order-1', order());
    db.orders.set('order-2', order({ id: 'order-2', icount_doc_id: 'sale-uniqid-2', city: ' tel aviv ', created_at: new Date(CREATED.getTime() - 60_000) }));

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'confirmed', receipt: 'invrec:1042' });
  });

  it('ignores a pending order placed too long before the receipt to be paid by it', async () => {
    db.orders.set('order-1', order());
    db.orders.set(
      'order-2',
      order({ id: 'order-2', icount_doc_id: 'sale-uniqid-2', city: 'Haifa', created_at: new Date(AFTER - RECEIPT_MAX_DELAY_MS - RECEIPT_CLOCK_SKEW_MS - 1000) })
    );

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'confirmed', receipt: 'invrec:1042' });
  });

  it('ignores an order that is already paid', async () => {
    db.orders.set('order-1', order());
    db.orders.set('order-2', order({ id: 'order-2', status: 'PAID', icount_doc_id: 'invrec:999', city: 'Haifa' }));

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'confirmed', receipt: 'invrec:1042' });
  });

  it('leaves a failed or cancelled order alone', async () => {
    db.orders.set('order-1', order({ status: 'CANCELLED' }));

    const result = await confirmOrderPayment('order-1', lookup([receipt()]));

    expect(result).toEqual({ kind: 'not_pending', status: 'CANCELLED' });
    expect(searches).toEqual([]);
  });
});
