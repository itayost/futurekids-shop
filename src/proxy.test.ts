import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from './proxy';
import { PAYMENT_RETURN_COOKIE } from '@/lib/payment-return';

const ORDER_ID = '3f2b6c1e-9a4d-4e8b-b1c2-7d5e8f9a0b1c';
const SITE = 'https://www.kidcode.org.il';

const visit = (path: string) => proxy(new NextRequest(`${SITE}${path}`));

describe('proxy on the payment return pages', () => {
  it('sends the buyer on to the clean success URL, before any page or tag loads', () => {
    const res = visit(`/payment/success?orderId=${ORDER_ID}&doc_id=12345&email=dana%40example.test&cc_last4=4242`);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${SITE}/payment/success`);
  });

  it('carries only the order id and iCount references, in a short-lived cookie', () => {
    const res = visit(`/payment/success?orderId=${ORDER_ID}&doc_id=12345&email=dana%40example.test&cc_last4=4242`);
    const cookie = res.cookies.get(PAYMENT_RETURN_COOKIE);
    expect(cookie?.value).toBe(`orderId=${ORDER_ID}&doc_id=12345`);
    expect(cookie?.path).toBe('/payment');
    expect(cookie?.maxAge).toBeGreaterThan(0);
    expect(res.headers.get('set-cookie')).not.toContain('dana');
    expect(res.headers.get('set-cookie')).not.toContain('4242');
  });

  it('cleans the failed page the same way', () => {
    const res = visit(`/payment/failed?orderId=${ORDER_ID}&error=declined&phone=0501234567`);
    expect(res.headers.get('location')).toBe(`${SITE}/payment/failed`);
    expect(res.cookies.get(PAYMENT_RETURN_COOKIE)?.value).toBe(`orderId=${ORDER_ID}&error=declined`);
  });

  it('lets the clean URL through untouched', () => {
    const res = visit('/payment/success');
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });
});
