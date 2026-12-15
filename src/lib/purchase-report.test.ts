import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  id: string;
  status: string;
  createdHoursAgo: number;
  purchase_reported_at: Date | null;
}

// A small orders table that answers the claim the way Postgres would.
const db = vi.hoisted(() => ({ orders: new Map<string, Row>(), statements: [] as string[] }));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    db.statements.push(text);
    if (!text.includes('UPDATE orders')) throw new Error(`unexpected statement: ${text}`);
    const order = db.orders.get(values[0] as string);
    const claimable =
      order &&
      ['PAID', 'SHIPPED'].includes(order.status) &&
      order.createdHoursAgo < 24 &&
      order.purchase_reported_at === null;
    if (!claimable) return [];
    db.orders.set(order.id, { ...order, purchase_reported_at: new Date() });
    return [{ id: order.id }];
  },
}));

import { claimPurchaseReport } from './purchase-report';

const ORDER_ID = '3f1c2a4e-8b7d-4c6a-9e2f-1a2b3c4d5e6f';

beforeEach(() => {
  db.orders.clear();
  db.statements.length = 0;
});

const addOrder = (row: Partial<Row> = {}) =>
  db.orders.set(ORDER_ID, { id: ORDER_ID, status: 'PAID', createdHoursAgo: 0, purchase_reported_at: null, ...row });

describe('claimPurchaseReport', () => {
  it('hands the report of a paid order to the first caller only', async () => {
    addOrder();
    expect(await claimPurchaseReport(ORDER_ID)).toBe(true);
    expect(await claimPurchaseReport(ORDER_ID)).toBe(false);
  });

  it('claims in one conditional UPDATE, so two browsers at once cannot both win', async () => {
    addOrder();
    await claimPurchaseReport(ORDER_ID);
    expect(db.statements).toHaveLength(1);
    expect(db.statements[0]).toContain('purchase_reported_at IS NULL');
    expect(db.statements[0]).toContain("status IN ('PAID', 'SHIPPED')");
    expect(db.statements[0]).toContain("created_at > NOW() - INTERVAL '1 day'");
  });

  it('refuses an order that is not paid', async () => {
    addOrder({ status: 'PENDING' });
    expect(await claimPurchaseReport(ORDER_ID)).toBe(false);
  });

  it('refuses an old order, so revisiting an old success page reports nothing', async () => {
    addOrder({ createdHoursAgo: 48 });
    expect(await claimPurchaseReport(ORDER_ID)).toBe(false);
  });

  it('refuses an unknown order', async () => {
    expect(await claimPurchaseReport(ORDER_ID)).toBe(false);
  });
});
