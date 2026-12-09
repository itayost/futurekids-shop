import { sql } from '@/lib/db';
import { findReceiptsIssuedBetween, getClientEmail, PAYPAGE_DOCTYPE, type IssuedReceipt } from '@/lib/icount';

// An order becomes PAID only when iCount itself shows a receipt for it: a
// payment page receipt for the order's total, issued while the order's sale
// link was valid, to an iCount client whose email is the order's email, not
// cancelled, and not already used to confirm another order. Nothing the browser
// or an IPN request sends is taken as proof of payment.
//
// iCount's receipt does not name the sale it paid for, so when another pending
// order with the same email and total could also own the receipt and ships
// somewhere else, neither is confirmed automatically: the shop confirms by hand.

// Allowance for clock drift between iCount and the database.
export const RECEIPT_CLOCK_SKEW_MS = 2 * 60_000;
// iCount's sale link expires two hours after checkout creates it.
export const RECEIPT_MAX_DELAY_MS = 2 * 60 * 60_000;
// Past this, an order is no longer confirmed automatically (the admin can).
export const MAX_ORDER_AGE_MS = 24 * 60 * 60_000;

// Postgres unique_violation: the unique index on claimed receipts refused a
// claim another order made at the same moment.
const UNIQUE_VIOLATION = '23505';

export type PaymentConfirmation =
  | { kind: 'not_found' }
  | { kind: 'not_pending'; status: string }
  | { kind: 'already_paid' }
  | { kind: 'confirmed'; receipt: string }
  | { kind: 'unconfirmed' };

export interface ReceiptLookup {
  findReceipts: (from: Date, to: Date) => Promise<IssuedReceipt[]>;
  clientEmail: (clientId: string) => Promise<string | null>;
}

const icountLookup: ReceiptLookup = {
  findReceipts: findReceiptsIssuedBetween,
  clientEmail: getClientEmail,
};

interface OrderRow {
  id: string;
  status: string;
  email: string;
  total: string | number;
  created_at: Date | string;
  // Checkout stores iCount's sale id here; a confirmed order holds its receipt.
  icount_doc_id: string | null;
  shipping_method: string | null;
  pickup_point_code: string | null;
  city: string | null;
  address: string | null;
  street: string | null;
  house_number: string | null;
  apartment: string | null;
}

const DESTINATION_FIELDS = [
  'shipping_method',
  'pickup_point_code',
  'city',
  'address',
  'street',
  'house_number',
  'apartment',
] as const;

const normalized = (value: string | null): string => (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

function destination(order: OrderRow): string {
  return DESTINATION_FIELDS.map((field) => normalized(order[field])).join('|');
}

const toAgorot = (shekels: number): number => Math.round(shekels * 100);
const sameEmail = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

interface ReceiptWindow {
  from: Date;
  to: Date;
}

function receiptWindow(order: OrderRow): ReceiptWindow {
  const placedAt = new Date(order.created_at).getTime();
  return {
    from: new Date(placedAt - RECEIPT_CLOCK_SKEW_MS),
    to: new Date(placedAt + RECEIPT_MAX_DELAY_MS + RECEIPT_CLOCK_SKEW_MS),
  };
}

// Receipts for the order's total in its window, oldest first. The buyer is
// checked afterwards, since that costs a request per receipt.
function candidateReceipts(order: OrderRow, saleWindow: ReceiptWindow, receipts: IssuedReceipt[]): IssuedReceipt[] {
  const total = toAgorot(Number(order.total));
  return receipts
    .filter(
      (r) =>
        r.doctype === PAYPAGE_DOCTYPE &&
        !r.cancelled &&
        toAgorot(r.total) === total &&
        r.issuedAt >= saleWindow.from.getTime() &&
        r.issuedAt <= saleWindow.to.getTime()
    )
    .sort((a, b) => a.issuedAt - b.issuedAt);
}

async function paidByBuyer(receipt: IssuedReceipt, order: OrderRow, lookup: ReceiptLookup): Promise<boolean> {
  const email = await lookup.clientEmail(receipt.clientId);
  return email !== null && sameEmail(email, order.email);
}

async function loadOrder(orderId: string): Promise<OrderRow | undefined> {
  const rows = await sql`
    SELECT id, status, email, total, created_at, icount_doc_id,
           shipping_method, pickup_point_code, city, address, street, house_number, apartment
    FROM orders WHERE id = ${orderId}
  `;
  return rows[0] as OrderRow | undefined;
}

// Other pending orders with the same email and total whose sale link was valid
// when the receipt was issued, so the receipt could belong to them instead.
async function twinOrders(order: OrderRow, receipt: IssuedReceipt): Promise<OrderRow[]> {
  const from = new Date(receipt.issuedAt - RECEIPT_MAX_DELAY_MS - RECEIPT_CLOCK_SKEW_MS);
  const to = new Date(receipt.issuedAt + RECEIPT_CLOCK_SKEW_MS);
  const rows = await sql`
    SELECT id, status, email, total, created_at, icount_doc_id,
           shipping_method, pickup_point_code, city, address, street, house_number, apartment
    FROM orders
    WHERE id <> ${order.id}
      AND LOWER(email) = LOWER(${order.email})
      AND total = ${order.total}
      AND created_at >= ${from}
      AND created_at <= ${to}
      AND status = 'PENDING'
  `;
  return rows as OrderRow[];
}

async function ownerIsAmbiguous(order: OrderRow, receipt: IssuedReceipt): Promise<boolean> {
  const twins = await twinOrders(order, receipt);
  const elsewhere = twins.filter((twin) => destination(twin) !== destination(order));
  if (elsewhere.length === 0) return false;
  console.warn('[payment] receipt could pay more than one order, confirm by hand', {
    receipt: `${receipt.doctype}:${receipt.docnum}`,
    orderIds: [order.id, ...elsewhere.map((twin) => twin.id)],
  });
  return true;
}

// Atomic PENDING -> PAID, claiming the receipt. Fails if another order already
// holds this receipt or the order is no longer pending.
async function claimReceipt(orderId: string, ref: string): Promise<boolean> {
  try {
    return await updateToPaid(orderId, ref);
  } catch (error) {
    if ((error as { code?: string }).code === UNIQUE_VIOLATION) return false;
    throw error;
  }
}

async function updateToPaid(orderId: string, ref: string): Promise<boolean> {
  const rows = await sql`
    UPDATE orders
    SET status = 'PAID',
        paid_at = NOW(),
        icount_doc_id = ${ref}
    WHERE id = ${orderId}
      AND status = 'PENDING'
      AND NOT EXISTS (
        SELECT 1 FROM orders other
        WHERE other.icount_doc_id = ${ref} AND other.id <> ${orderId}
      )
    RETURNING id
  `;
  return rows.length > 0;
}

export async function confirmOrderPayment(
  orderId: string,
  lookup: ReceiptLookup = icountLookup
): Promise<PaymentConfirmation> {
  const order = await loadOrder(orderId);
  if (!order) return { kind: 'not_found' };
  if (order.status === 'PAID') return { kind: 'already_paid' };
  if (order.status !== 'PENDING') return { kind: 'not_pending', status: order.status };
  // Not created by checkout (no sale id), or too old to match a receipt safely.
  if (!order.icount_doc_id) return { kind: 'unconfirmed' };
  if (Date.now() - new Date(order.created_at).getTime() > MAX_ORDER_AGE_MS) return { kind: 'unconfirmed' };

  const saleWindow = receiptWindow(order);
  const receipts = await lookup.findReceipts(saleWindow.from, saleWindow.to);

  for (const receipt of candidateReceipts(order, saleWindow, receipts)) {
    if (!(await paidByBuyer(receipt, order, lookup))) continue;
    if (await ownerIsAmbiguous(order, receipt)) continue;

    const ref = `${receipt.doctype}:${receipt.docnum}`;
    if (await claimReceipt(orderId, ref)) return { kind: 'confirmed', receipt: ref };

    // Another request may have confirmed this order in the meantime.
    const current = await loadOrder(orderId);
    if (current?.status === 'PAID') return { kind: 'already_paid' };
  }

  return { kind: 'unconfirmed' };
}
