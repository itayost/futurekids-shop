import { normalizeIsraeliMobile } from '@/lib/whatsapp/phone';
import { localDigits, type AdminOrder, type OrderStatus } from './orders';

const TIME_ZONE = 'Asia/Jerusalem';
const DAY_MS = 24 * 60 * 60 * 1000;

const dayParts = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric' });
const hourOf = new Intl.DateTimeFormat('he-IL', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: false });

function israeliDay(date: Date): { year: string; label: string } {
  const part = (type: string) => dayParts.formatToParts(date).find((p) => p.type === type)?.value ?? '';
  return { year: part('year'), label: `${part('day')}.${part('month')}` };
}

const sameDay = (a: Date, b: Date) => dayParts.format(a) === dayParts.format(b);

// "היום, 11:41", "אתמול, 21:05", "2.12", "30.12.2025". The hour matters for
// the last two days; `hour` keeps it always or drops it.
export function formatWhen(iso: string | null, now: Date, hour: 'recent' | 'always' | 'never' = 'recent'): string {
  const date = new Date(iso ?? NaN);
  if (Number.isNaN(date.getTime())) return '';

  const time = hour === 'never' ? '' : `, ${hourOf.format(date)}`;
  if (sameDay(date, now)) return `היום${time}`;
  if (sameDay(date, new Date(now.getTime() - DAY_MS))) return `אתמול${time}`;

  const { year, label } = israeliDay(date);
  const day = year === israeliDay(now).year ? label : `${label}.${year}`;
  return hour === 'always' ? `${day}${time}` : day;
}

// The states as the owner picks them when changing an order by hand.
export const STATUS_NAMES: Record<OrderStatus, string> = {
  PENDING: 'לא שולמה',
  PAID: 'שולמה, מחכה לשליחה',
  SHIPPED: 'נשלחה',
  DELIVERED: 'נמסרה',
  CANCELLED: 'בוטלה',
};

export function statusLabel({ status, shipped_at }: Pick<AdminOrder, 'status' | 'shipped_at'>, now: Date): string {
  const sentOn = status === 'SHIPPED' ? formatWhen(shipped_at, now, 'never') : '';
  return sentOn ? `${STATUS_NAMES.SHIPPED} ${sentOn}` : STATUS_NAMES[status];
}

export const ordersCount = (count: number) => (count === 1 ? 'הזמנה אחת' : `${count} הזמנות`);

const some = (count: number, one: string, many: string) => (count === 1 ? `אחת ${one}` : `${count} ${many}`);

// Where the ready orders go: "2 עד הבית, אחת לנקודת חלוקה."
export function queueText(counts: Record<'delivery' | 'pickup-point' | 'other', number>): string {
  const kinds = [
    { count: counts.delivery, one: 'עד הבית', many: 'עד הבית' },
    { count: counts['pickup-point'], one: 'לנקודת חלוקה', many: 'לנקודות חלוקה' },
    { count: counts.other, one: 'בלי דרך משלוח', many: 'בלי דרך משלוח' },
  ].filter(({ count }) => count > 0);

  if (kinds.length === 1) return kinds[0].count === 1 ? `${kinds[0].one}.` : `כולן ${kinds[0].many}.`;
  return `${kinds.map(({ count, one, many }) => some(count, one, many)).join(', ')}.`;
}

// The number keeps to its word when the line breaks.
export const copiesText = (quantity: number) => (quantity === 1 ? 'עותק אחד' : `${quantity}\u00a0עותקים`);

export function itemsText(items: { productName: string; quantity: number }[]): string {
  if (items.length === 0) return 'אין פריטים רשומים';
  return items
    .map(({ productName, quantity }) => (quantity > 1 ? `${productName}, ${copiesText(quantity)}` : productName))
    .join(', ');
}

const WAYS: Record<string, string> = { delivery: 'עד הבית', 'pickup-point': 'נקודת חלוקה' };

export const shippingText = ({ shipping_method, city }: Pick<AdminOrder, 'shipping_method' | 'city'>) =>
  [WAYS[shipping_method ?? ''] ?? 'בלי דרך משלוח', city].filter(Boolean).join(', ');

// Where the parcel goes. The checkout writes a pickup point's name into the
// address, older orders may not have it there.
export function placeText({
  address,
  city,
  pickup_point_name: point,
}: Pick<AdminOrder, 'address' | 'city' | 'pickup_point_name'>): string {
  const missing = point && !address?.includes(point) ? point : null;
  return [missing, address, city].filter(Boolean).join(', ') || 'אין כתובת רשומה';
}

export function formatMoney(amount: number | string | null): string {
  if (amount === null || amount === '') return '';
  const value = Number(amount);
  if (!Number.isFinite(value)) return '';
  return `${Number.isInteger(value) ? value : value.toFixed(2)} ₪`;
}

// 050-000-0034 for a mobile, 03-123-4567 for a landline, anything else as is.
export function displayPhone(phone: string): string {
  const digits = localDigits(phone);
  if (!/^0\d{8,9}$/.test(digits)) return phone ?? '';
  return `${digits.slice(0, -7)}-${digits.slice(-7, -4)}-${digits.slice(-4)}`;
}

export function contactLinks({ phone, email }: Pick<AdminOrder, 'phone' | 'email'>) {
  const mobile = normalizeIsraeliMobile(phone);
  const digits = localDigits(phone);
  return {
    call: digits ? `tel:${digits}` : null,
    whatsapp: mobile.ok ? `https://wa.me/${mobile.e164.slice(1)}` : null,
    mail: email ? `mailto:${email}` : null,
  };
}
