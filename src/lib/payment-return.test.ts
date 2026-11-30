import { describe, expect, it } from 'vitest';
import { keptReturnParams, PAYMENT_RETURN_COOKIE, readPaymentReturnCookie } from './payment-return';

const ORDER_ID = '3f2b6c1e-9a4d-4e8b-b1c2-7d5e8f9a0b1c';

// What iCount appends to the return URL, as reported from a live test.
const ICOUNT_RETURN = new URLSearchParams({
  orderId: ORDER_ID,
  doc_id: '12345',
  payment_id: 'pay-1',
  customer_name: 'דנה כהן',
  email: 'dana@example.test',
  phone: '0501234567',
  cc_last4: '4242',
  sum: '190',
});

describe('keptReturnParams', () => {
  it('keeps only what the payment pages use', () => {
    const kept = keptReturnParams(ICOUNT_RETURN);
    expect([...kept.keys()].sort()).toEqual(['doc_id', 'orderId', 'payment_id']);
    expect(kept.get('orderId')).toBe(ORDER_ID);
  });

  it('never keeps customer or card details', () => {
    const kept = keptReturnParams(ICOUNT_RETURN).toString();
    for (const leaked of ['dana', '0501234567', '4242', 'customer_name', 'email']) {
      expect(kept).not.toContain(leaked);
    }
  });

  it('keeps the error message of a failed payment, capped in length', () => {
    const kept = keptReturnParams(new URLSearchParams({ orderId: ORDER_ID, error: 'x'.repeat(1000) }));
    expect(kept.get('error')).toHaveLength(300);
  });

  it('is empty when nothing it needs is there', () => {
    expect(keptReturnParams(new URLSearchParams({ utm_source: 'x' })).toString()).toBe('');
  });
});

describe('readPaymentReturnCookie', () => {
  const cookie = (value: string) => `_ga=GA1.1.1; ${PAYMENT_RETURN_COOKIE}=${encodeURIComponent(value)}; other=1`;

  it('reads the kept values back from the cookie header', () => {
    const params = readPaymentReturnCookie(cookie(keptReturnParams(ICOUNT_RETURN).toString()));
    expect(params.get('orderId')).toBe(ORDER_ID);
    expect(params.get('doc_id')).toBe('12345');
  });

  it('drops anything else even if the cookie was tampered with', () => {
    const params = readPaymentReturnCookie(cookie(`orderId=${ORDER_ID}&email=dana@example.test`));
    expect(params.get('email')).toBeNull();
    expect(params.get('orderId')).toBe(ORDER_ID);
  });

  it('is empty with no cookie or a malformed one', () => {
    expect(readPaymentReturnCookie('').toString()).toBe('');
    expect(readPaymentReturnCookie(`${PAYMENT_RETURN_COOKIE}=%E0%A4%A`).toString()).toBe('');
  });
});
