import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({
  statements: [] as { text: string; values: unknown[] }[],
  coupon: null as unknown,
  failConsentUpdate: false,
}));
const icount = vi.hoisted(() => ({
  items: [] as { name: string; price: number; quantity: number }[],
  urls: {} as { successUrl?: string; failureUrl?: string; ipnUrl?: string },
}));
const intake = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
  fail: false,
  withdrawals: [] as { rawPhone: string; email: string }[],
  failWithdraw: false,
}));
const rate = vi.hoisted(() => ({ allowed: true, calls: [] as Record<string, unknown>[] }));

// after() needs a request scope that Vitest does not have. The mock keeps the
// tasks, and checkout() runs them once the response is out.
const deferred = vi.hoisted(() => ({ tasks: [] as (() => unknown)[] }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: unknown) => {
    deferred.tasks.push(typeof task === 'function' ? (task as () => unknown) : () => task);
  },
}));

async function runAfterTasks() {
  for (const task of deferred.tasks.splice(0)) await task();
}

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    db.statements.push({ text, values });
    if (text.includes('INSERT INTO orders')) return [{ id: 'order-1', created_at: 'now' }];
    if (text.includes('FROM coupons')) return db.coupon ? [db.coupon] : [];
    if (text.includes('SET wa_reminder_consent') && db.failConsentUpdate) {
      throw new Error('column "wa_reminder_consent" does not exist');
    }
    return [];
  },
}));

vi.mock('@/lib/icount', () => ({
  createPaymentUrl: async (options: { items: typeof icount.items } & typeof icount.urls) => {
    icount.items = options.items;
    icount.urls = { successUrl: options.successUrl, failureUrl: options.failureUrl, ipnUrl: options.ipnUrl };
    return { saleUrl: 'https://pay.example.test', saleUniqid: 'sale-1' };
  },
}));

vi.mock('@/lib/cart-sequence/intake', () => ({
  startCartSequence: async (input: Record<string, unknown>) => {
    intake.calls.push(input);
    if (intake.fail) throw new Error('sequence store down');
    return 'started';
  },
  withdrawCartSequenceConsent: async (rawPhone: string, email: string) => {
    intake.withdrawals.push({ rawPhone, email });
    if (intake.failWithdraw) throw new Error('sequence store down');
    return 1;
  },
}));

vi.mock('@/lib/rate-limit', () => ({
  clientIp: () => '203.0.113.9',
  rateLimitAllows: async (params: Record<string, unknown>) => {
    rate.calls.push(params);
    return rate.allowed;
  },
}));

const changed = vi.hoisted(() => ({ jobs: [] as string[] }));
vi.mock('@/lib/cron-work', () => ({ workChanged: (job: string) => changed.jobs.push(job) }));
vi.mock('@/lib/cart-sequence/repository', () => ({ postgresCartSequenceRepository: {} }));

import { POST } from './route';

// Before the sitewide sale.
const DURING = Date.parse('2026-11-20T12:00:00+02:00');
// A regular day: the eve of the sitewide sale, which has no end date for now.
const REGULAR = Date.parse('2026-11-28T12:00:00+02:00');
// The days of the ended Shopping IL sale, now priced like any other day.
const SHOPPING_IL = Date.parse('2026-11-04T12:00:00+02:00');
// The sitewide sale, 15% off from 29.11, now the start-of-year sale.
const SALE_DAY = Date.parse('2026-12-07T12:00:00+02:00');

const unit = (productId: string, quantity = 1) => ({ productId, name: 'ignored', price: 1, quantity });
const BOOKS = ['ai-book', 'encryption-book', 'algorithms-book'].map((id) => unit(id));
const WORKBOOKS = ['ai-workbook', 'encryption-workbook', 'algorithms-workbook'].map((id) => unit(id));

function postCheckout(items: unknown[], extra: Record<string, unknown> = {}) {
  const body = {
    firstName: 'a', lastName: 'b', email: 'a@example.test', phone: '050', city: 'c', address: 'd',
    shippingMethod: 'pickup-point', items, ...extra,
  };
  return POST(new Request('http://localhost/api/checkout', { method: 'POST', body: JSON.stringify(body) }) as NextRequest);
}

// The response, after the work deferred past it has run.
async function checkout(items: unknown[], extra: Record<string, unknown> = {}) {
  const res = await postCheckout(items, extra);
  await runAfterTasks();
  return res;
}

// The `total` value handed to the orders INSERT, by its place in the statement.
const orderTotal = () => db.statements.find((s) => s.text.includes('INSERT INTO orders'))?.values[9];
const itemPrices = () =>
  db.statements.filter((s) => s.text.includes('INSERT INTO order_items')).map((s) => s.values[4]);
const wroteOrder = () => db.statements.some((s) => s.text.includes('INSERT INTO orders'));

beforeEach(() => {
  changed.jobs = [];
  deferred.tasks = [];
  db.statements = [];
  db.coupon = null;
  db.failConsentUpdate = false;
  icount.items = [];
  icount.urls = {};
  intake.calls = [];
  intake.fail = false;
  intake.withdrawals = [];
  intake.failWithdraw = false;
  rate.allowed = true;
  rate.calls = [];
});

afterEach(() => vi.useRealTimers());

// Pickup ships free from ₪120 of products; the carts below it pay ₪20.
describe('POST /api/checkout on a regular day', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: REGULAR }));

  it('gives iCount payment links with a single slash, also when the site address ends with one', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://www.kidcode.org.il/');
    try {
      await checkout([unit('riddles-book-1')]);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(icount.urls.ipnUrl).toBe('https://www.kidcode.org.il/api/payment/ipn');
    expect(icount.urls.successUrl).toMatch(/^https:\/\/www\.kidcode\.org\.il\/payment\/success\?orderId=/);
    expect(icount.urls.failureUrl).toMatch(/^https:\/\/www\.kidcode\.org\.il\/payment\/failed\?orderId=/);
  });

  it('charges the riddles book its ₪120 list price and stores it on the order', async () => {
    const res = await checkout([unit('riddles-book-1')]);
    expect(res.status).toBe(200);
    expect(orderTotal()).toBe(120);
    expect(itemPrices()).toEqual([120]);
  });

  it('charges the trilogy its list price', async () => {
    await checkout([unit('ai-book'), unit('ai-workbook')]);
    expect(orderTotal()).toBe(105 + 20);
    expect(itemPrices()).toEqual([75, 30]);
  });

  it('sends iCount lines that add up to the order total', async () => {
    await checkout([...BOOKS, ...WORKBOOKS, unit('riddles-book-1')]);
    const sum = icount.items.reduce((total, line) => total + line.price * line.quantity, 0);
    expect(orderTotal()).toBe(270 + 120);
    expect(sum).toBe(270 + 120);
  });

  it('ignores a price sent by the browser', async () => {
    await checkout([{ productId: 'riddles-book-1', quantity: 1, price: 1 }]);
    expect(itemPrices()).toEqual([120]);
  });

  // A plain list price with no promo of its own, so a coupon applies to it,
  // and takes it under the free pickup threshold.
  it('takes a coupon on the riddles book', async () => {
    db.coupon = {
      id: '1', code: 'CLUB10', discount_type: 'percent', discount_value: 10,
      min_subtotal: null, max_uses: null, used_count: 0, active: true, expires_at: null,
    };
    const res = await checkout([unit('riddles-book-1')], { couponCode: 'CLUB10' });
    expect(res.status).toBe(200);
    expect(orderTotal()).toBe(120 - 12 + 20);
  });
});

describe('POST /api/checkout on the days of the ended Shopping IL sale', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: SHOPPING_IL }));

  it('charges list price', async () => {
    await checkout([unit('ai-book'), unit('ai-workbook')]);
    expect(orderTotal()).toBe(105 + 20);
    expect(itemPrices()).toEqual([75, 30]);
  });

  it('takes a coupon', async () => {
    db.coupon = {
      id: '1', code: 'CLUB10', discount_type: 'percent', discount_value: 10,
      min_subtotal: null, max_uses: null, used_count: 0, active: true, expires_at: null,
    };
    const res = await checkout([unit('ai-book')], { couponCode: 'CLUB10' });
    expect(res.status).toBe(200);
    expect(orderTotal()).toBe(75 - 8 + 20);
  });
});

describe('POST /api/checkout during the sale', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: SALE_DAY }));

  const CLUB10 = {
    id: '1', code: 'CLUB10', discount_type: 'percent', discount_value: 10,
    min_subtotal: null, max_uses: null, used_count: 0, active: true, expires_at: null,
  };

  // ₪88 of products is under the ₪120 free pickup threshold.
  it('charges 15% off and stores the sale prices on the order', async () => {
    const res = await checkout([unit('ai-book'), unit('ai-workbook')]);
    expect(res.status).toBe(200);
    expect(orderTotal()).toBe(88 + 20);
    expect(itemPrices()).toEqual([63, 25]);
  });

  it('charges the researchers bundle 15% off its regular price', async () => {
    await checkout([...BOOKS, ...WORKBOOKS]);
    expect(orderTotal()).toBe(229);
  });

  it('holds the riddles book at ₪102', async () => {
    await checkout([unit('riddles-book-1')]);
    expect(orderTotal()).toBe(102 + 20);
    expect(itemPrices()).toEqual([102]);
  });

  it('sends iCount lines that add up to the order total', async () => {
    await checkout([...BOOKS, ...WORKBOOKS, unit('riddles-book-1')]);
    const sum = icount.items.reduce((total, line) => total + line.price * line.quantity, 0);
    expect(orderTotal()).toBe(229 + 102);
    expect(sum).toBe(229 + 102);
  });

  it('rejects any coupon without writing an order', async () => {
    db.coupon = CLUB10;
    const res = await checkout([unit('ai-book'), unit('ai-workbook', 2)], { couponCode: 'CLUB10' });
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.couponRejected).toBe(true);
    expect(body.message).toContain('במבצע תחילת שנה');
    expect(wroteOrder()).toBe(false);
  });

  // A tab opened before the sale still shows the list price.
  it('stops before charging when the page still showed the price from before the sale', async () => {
    const res = await checkout([unit('ai-book'), unit('ai-workbook')], { expectedTotal: 105 + 20 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ priceChanged: true, total: 88 + 20 });
    expect(wroteOrder()).toBe(false);
  });
});

describe('POST /api/checkout outside the sale', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: REGULAR }));

  it('charges the regular bundle price', async () => {
    await checkout([...BOOKS, ...WORKBOOKS]);
    expect(orderTotal()).toBe(270);
  });

  // A tab that still shows ₪113 of sale prices and paid pickup once the sale
  // is over. Charging ₪135 without a word is the one thing this must never do.
  const SET = [unit('ai-book'), unit('ai-workbook', 2)];
  it('stops before charging when the customer saw a different total', async () => {
    const res = await checkout(SET, { expectedTotal: 113 + 20 });
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body).toEqual({ priceChanged: true, total: 135 });
    expect(wroteOrder()).toBe(false);
  });

  it('goes ahead once the customer has confirmed the new total', async () => {
    const res = await checkout(SET, { expectedTotal: 135 });
    expect(res.status).toBe(200);
    expect(orderTotal()).toBe(135);
  });
});

describe('POST /api/checkout free shipping', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: REGULAR }));

  const DELIVERY = { shippingMethod: 'delivery', address: undefined, street: 'Herzl', houseNumber: '1' };
  // The shipping_cost value handed to the orders INSERT, by its place in the statement.
  const orderShippingCost = () => db.statements.find((s) => s.text.includes('INSERT INTO orders'))?.values[11];
  const icountSum = () => icount.items.reduce((total, line) => total + line.price * line.quantity, 0);

  it('charges for a pickup point below ₪120', async () => {
    await checkout([unit('ai-book'), unit('ai-workbook')]);
    expect(orderTotal()).toBe(105 + 20);
    expect(orderShippingCost()).toBe(20);
  });

  it('ships to a pickup point free from ₪120 and records the free shipping', async () => {
    await checkout([unit('ai-book'), unit('ai-workbook', 2)]);
    expect(orderTotal()).toBe(135);
    expect(orderShippingCost()).toBe(0);
    expect(icount.items.map((line) => line.name)).not.toContain(expect.stringContaining('נקודת איסוף'));
    expect(icountSum()).toBe(135);
  });

  it('charges for home delivery below ₪300', async () => {
    await checkout([unit('ai-book'), unit('ai-workbook')], DELIVERY);
    expect(orderTotal()).toBe(105 + 40);
    expect(icountSum()).toBe(105 + 40);
  });

  it('delivers home free from ₪300', async () => {
    await checkout([unit('ai-book', 4)], DELIVERY);
    expect(orderTotal()).toBe(300);
    expect(icountSum()).toBe(300);
  });

  // The threshold is what the products cost after every discount, coupon
  // included: a coupon that takes the cart under it loses the free shipping.
  const CLUB10 = {
    id: '1', code: 'CLUB10', discount_type: 'percent', discount_value: 10,
    min_subtotal: null, max_uses: null, used_count: 0, active: true, expires_at: null,
  };

  it('charges for a pickup point when a coupon takes the products under ₪120', async () => {
    db.coupon = CLUB10;
    const res = await checkout([unit('riddles-book-1')], { couponCode: 'CLUB10' });
    expect(res.status).toBe(200);
    expect(orderTotal()).toBe(120 - 12 + 20);
    expect(orderShippingCost()).toBe(20);
    expect(icountSum()).toBe(120 - 12 + 20);
  });

  it('keeps the pickup point free when the products are still ₪120 or more after the coupon', async () => {
    db.coupon = CLUB10;
    await checkout([unit('ai-book'), unit('ai-workbook', 2)], { couponCode: 'CLUB10' });
    expect(orderTotal()).toBe(135 - 14);
    expect(orderShippingCost()).toBe(0);
  });

  it('charges for home delivery when a coupon takes the products under ₪300', async () => {
    db.coupon = CLUB10;
    await checkout([unit('ai-book', 4)], { ...DELIVERY, couponCode: 'CLUB10' });
    expect(orderTotal()).toBe(300 - 30 + 40);
    expect(icountSum()).toBe(300 - 30 + 40);
  });

  it('stops before charging when the page still showed paid shipping', async () => {
    const res = await checkout([unit('ai-book'), unit('ai-workbook', 2)], { expectedTotal: 135 + 20 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ priceChanged: true, total: 135 });
    expect(wroteOrder()).toBe(false);
  });
});

describe('POST /api/checkout WhatsApp reminder consent', () => {
  const WHATSAPP_ENV: Record<string, string> = {
    WHATSAPP_PHONE_NUMBER_ID: 'test-phone-id',
    WHATSAPP_ACCESS_TOKEN: 'test-access-token',
    WHATSAPP_APP_SECRET: 'test-app-secret',
    WHATSAPP_VERIFY_TOKEN: 'test-verify-token',
    WHATSAPP_CART_TEMPLATE_STEP1: 'step1',
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: DURING });
    for (const [key, value] of Object.entries(WHATSAPP_ENV)) vi.stubEnv(key, value);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const orderInsert = () => db.statements.find((s) => s.text.includes('INSERT INTO orders'));
  const consentUpdates = () => db.statements.filter((s) => s.text.includes('SET wa_reminder_consent'));
  const paymentUrlReturned = async (res: Response) => {
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).toContain('pay.example.test');
  };

  it('keeps the consent out of the orders INSERT, ticked or not', async () => {
    for (const extra of [{ waReminderConsent: true }, { waReminderConsent: false }]) {
      db.statements = [];
      await checkout([unit('ai-book')], extra);
      expect(orderInsert()?.text).not.toContain('wa_reminder_consent');
    }
  });

  it('records the consent with its own UPDATE and starts a sequence with the order id and catalogue items', async () => {
    await checkout([unit('ai-book', 2)], { waReminderConsent: true, phone: '0501234567' });
    expect(consentUpdates()).toHaveLength(1);
    expect(consentUpdates()[0].text).toContain('UPDATE orders SET wa_reminder_consent = true WHERE id =');
    expect(consentUpdates()[0].values).toEqual(['order-1']);
    expect(intake.calls).toHaveLength(1);
    expect(intake.calls[0]).toMatchObject({
      orderId: 'order-1',
      consent: true,
      rawPhone: '0501234567',
      items: [{ productId: 'ai-book', quantity: 2 }],
    });
    expect(intake.calls[0].createdAt).toBeInstanceOf(Date);
    expect(Number.isNaN((intake.calls[0].createdAt as Date).getTime())).toBe(false);
    expect(intake.withdrawals).toEqual([]);
    expect(changed.jobs).toEqual(['cart-sequences']);
  });

  it('runs no consent UPDATE and starts nothing when the box is unticked or missing', async () => {
    for (const extra of [{ waReminderConsent: false }, {}, { waReminderConsent: 'yes' }]) {
      db.statements = [];
      await checkout([unit('ai-book')], extra);
      expect(consentUpdates()).toHaveLength(0);
    }
    expect(intake.calls).toHaveLength(0);
    expect(changed.jobs).toEqual([]);
  });

  it('returns the payment URL before any reminder work runs', async () => {
    const res = await postCheckout([unit('ai-book')], { waReminderConsent: true, phone: '0501234567' });
    expect(consentUpdates()).toHaveLength(0);
    expect(intake.calls).toHaveLength(0);
    await paymentUrlReturned(res);

    await runAfterTasks();

    expect(consentUpdates()).toHaveLength(1);
    expect(intake.calls).toHaveLength(1);
  });

  it('withdraws the consent for the same phone and email when the box is unticked', async () => {
    await checkout([unit('ai-book')], { waReminderConsent: false, phone: '0501234567' });
    expect(intake.withdrawals).toEqual([{ rawPhone: '0501234567', email: 'a@example.test' }]);
  });

  it('still returns the payment URL when withdrawing the consent throws, and logs no phone', async () => {
    intake.failWithdraw = true;
    await paymentUrlReturned(await checkout([unit('ai-book')], { waReminderConsent: false, phone: '0501234567' }));
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('0501234567');
  });

  it('still returns the payment URL when starting the sequence throws', async () => {
    intake.fail = true;
    await paymentUrlReturned(await checkout([unit('ai-book')], { waReminderConsent: true }));
  });

  it('still returns the payment URL, and starts nothing, when the consent UPDATE is rejected', async () => {
    db.failConsentUpdate = true;
    await paymentUrlReturned(await checkout([unit('ai-book')], { waReminderConsent: true }));
    expect(intake.calls).toHaveLength(0);
  });

  it('records the consent but starts nothing when WhatsApp is not configured', async () => {
    for (const key of Object.keys(WHATSAPP_ENV)) vi.stubEnv(key, '');
    await paymentUrlReturned(await checkout([unit('ai-book')], { waReminderConsent: true }));
    expect(consentUpdates()).toHaveLength(1);
    expect(intake.calls).toHaveLength(0);
    expect(rate.calls).toHaveLength(0);
  });

  it('allows 5 starts per IP per hour', async () => {
    await checkout([unit('ai-book')], { waReminderConsent: true });
    expect(rate.calls).toEqual([{ scope: 'wa-cart-start', ip: '203.0.113.9', limit: 5, windowSeconds: 3600 }]);
  });

  it('skips the start but keeps the order and the consent when the rate limit is reached', async () => {
    rate.allowed = false;
    const res = await checkout([unit('ai-book')], { waReminderConsent: true, phone: '0501234567' });
    await paymentUrlReturned(res);
    expect(intake.calls).toHaveLength(0);
    expect(consentUpdates()).toHaveLength(1);
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    expect(logged).toContain('rate limited');
    expect(logged).not.toContain('203.0.113.9');
    expect(logged).not.toContain('0501234567');
  });
});
