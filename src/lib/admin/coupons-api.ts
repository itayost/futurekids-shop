import type { Coupon } from '@/lib/coupons';
import { json, request } from './api';
import type { CouponTerms } from './coupons';

const URL = '/api/coupons';
const TAKEN = 409;

const couponIn = async (response: Response) => ((await response.json()) as { coupon: Coupon }).coupon;

export async function fetchCoupons(): Promise<Coupon[]> {
  return ((await (await request(URL)).json()) as { coupons: Coupon[] }).coupons;
}

// null when there already is a coupon with this code.
export async function createCoupon(code: string, terms: CouponTerms): Promise<Coupon | null> {
  const response = await request(URL, json('POST', { code, ...terms }), [TAKEN]);
  return response.status === TAKEN ? null : couponIn(response);
}

export const editCoupon = async (id: string, terms: CouponTerms) => couponIn(await request(URL, json('PUT', { id, ...terms })));

export const switchCoupon = async (id: string, active: boolean) => couponIn(await request(URL, json('PATCH', { id, active })));

export async function deleteCoupon(id: string): Promise<void> {
  await request(`${URL}?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
}
