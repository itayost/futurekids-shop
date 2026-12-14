import { isExpired, isUsedUp, normalizeCode, type Coupon, type DiscountType } from '@/lib/coupons';
import { israelDay } from '@/lib/israel-time';
import { formatDay, formatMoney } from './orders-text';

// 'over' is past its last day or its last use. The switch cannot bring it
// back, only editing can.
export type CouponState = 'on' | 'off' | 'over';

export function couponState(coupon: Coupon, now: Date): CouponState {
  if (isExpired(coupon, now) || isUsedUp(coupon)) return 'over';
  return coupon.active ? 'on' : 'off';
}

// What the owner decides about a coupon, apart from its code.
export interface CouponTerms {
  discount_type: DiscountType;
  discount_value: number;
  min_subtotal: number | null;
  max_uses: number | null;
  // The last day it works, "2026-12-31".
  expires_at: string | null;
}

type Discount = Pick<CouponTerms, 'discount_type' | 'discount_value'>;
type Uses = Pick<Coupon, 'max_uses' | 'used_count'>;

export const amountText = ({ discount_type, discount_value }: Discount) =>
  discount_type === 'percent' ? `${discount_value}%` : formatMoney(discount_value);

export const discountText = (discount: Discount) => `${amountText(discount)} הנחה`;

export const conditionText = ({ min_subtotal }: Pick<CouponTerms, 'min_subtotal'>) =>
  min_subtotal === null ? '' : `מעל ${formatMoney(min_subtotal)}`;

export function timesText(count: number): string {
  if (count === 1) return 'פעם אחת';
  return count === 2 ? 'פעמיים' : `${count} פעמים`;
}

export function usedText({ used_count: used, max_uses: most }: Uses): string {
  if (used === 0) return most === null ? 'עוד לא נוצל' : `עוד לא נוצל, אפשר ${timesText(most)}`;
  return most === null ? `נוצל ${timesText(used)}` : `נוצל ${used} מתוך ${most}`;
}

export const untilText = ({ expires_at }: Pick<Coupon, 'expires_at'>, now: Date) =>
  expires_at === null ? '' : `עד ${formatDay(israelDay(new Date(expires_at)), now)} כולל`;

// "2026-12-31" as "31.12.2026".
export const fullDay = (day: string) => day.split('-').map(Number).reverse().join('.');

// What follows "10% הנחה עם הקוד GIFT10" in the summary under the form.
export function limitsText({ min_subtotal, max_uses, expires_at }: Omit<CouponTerms, keyof Discount>): string {
  return [
    min_subtotal !== null && `בהזמנה מעל ${formatMoney(min_subtotal)}`,
    expires_at !== null && `עד ${fullDay(expires_at)} כולל`,
    max_uses !== null && (max_uses === 1 ? 'לשימוש אחד בלבד' : `ל-${max_uses} השימושים הראשונים`),
  ]
    .filter(Boolean)
    .map((limit) => `, ${limit}`)
    .join('');
}

const CODE = /^[A-Z0-9_-]{1,40}$/;

export type ReadCode = { ok: true; code: string } | { ok: false; error: string };

export function readCode(text: unknown): ReadCode {
  const code = normalizeCode(typeof text === 'string' ? text : '');
  if (!code) return { ok: false, error: 'צריך לכתוב קוד' };
  if (!CODE.test(code)) return { ok: false, error: 'הקוד יכול להכיל רק אותיות באנגלית ומספרים, בלי רווחים' };
  return { ok: true, code };
}

export type TermsField = keyof CouponTerms;
export type TermsErrors = Partial<Record<TermsField, string>>;
export type ReadTerms = { ok: true; terms: CouponTerms } | { ok: false; errors: TermsErrors };

const MAX_PERCENT = 100;
const MOST_USES = 1_000_000;
const AMOUNT = /^\d+(\.\d{1,2})?$/;
const WHOLE = /^\d+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const textOf = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : value == null ? '' : 'לא תקין');
const positive = (text: string, pattern: RegExp) => (pattern.test(text) && Number(text) > 0 ? Number(text) : null);

function discountError(type: unknown, value: number | null): string | undefined {
  if (value === null) return type === 'fixed' ? 'צריך לכתוב כמה שקלים, במספר' : 'צריך לכתוב כמה אחוזים, במספר';
  return type === 'percent' && value > MAX_PERCENT ? 'ההנחה יכולה להיות עד 100 אחוז' : undefined;
}

// A date that does not exist, such as 30 February, turns into another day.
const isDay = (text: string) => DAY.test(text) && new Date(`${text}T00:00:00Z`).toJSON()?.startsWith(text) === true;

// Reads the terms as they were typed, on the form and again on the server. An
// empty limit means no limit.
export function readTerms(raw: unknown): ReadTerms {
  const typed = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<TermsField, unknown>;
  const { discount_type: type } = typed;
  const [minText, usesText, dayText] = [textOf(typed.min_subtotal), textOf(typed.max_uses), textOf(typed.expires_at)];
  const value = positive(textOf(typed.discount_value), AMOUNT);
  const min = positive(minText, AMOUNT);
  const uses = positive(usesText, WHOLE);

  const found: TermsErrors = {
    discount_type: type === 'percent' || type === 'fixed' ? undefined : 'צריך לבחור סוג הנחה',
    discount_value: discountError(type, value),
    min_subtotal: minText && min === null ? 'צריך סכום בשקלים, או להשאיר ריק' : undefined,
    max_uses: usesText && (uses === null || uses > MOST_USES) ? 'צריך מספר שלם, או להשאיר ריק' : undefined,
    expires_at: dayText && !isDay(dayText) ? 'התאריך לא תקין' : undefined,
  };
  const errors = Object.fromEntries(Object.entries(found).filter(([, error]) => error)) as TermsErrors;
  if (value === null || Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    terms: { discount_type: type as DiscountType, discount_value: value, min_subtotal: min, max_uses: uses, expires_at: dayText || null },
  };
}

// The terms as text, the way the form holds them.
export type TermsForm = Record<Exclude<TermsField, 'discount_type'>, string> & Pick<CouponTerms, 'discount_type'>;

const asText = (value: number | null) => (value === null ? '' : String(value));

export const formOf = ({ discount_type, discount_value, min_subtotal, max_uses, expires_at }: Coupon): TermsForm => ({
  discount_type,
  discount_value: asText(discount_value),
  min_subtotal: asText(min_subtotal),
  max_uses: asText(max_uses),
  expires_at: expires_at === null ? '' : israelDay(new Date(expires_at)),
});
