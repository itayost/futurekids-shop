import { formatMoney, displayPhone, formatWhen } from './orders-text';
import type { Person, RemovalReason } from './people';

export const personName = ({ name }: Pick<Person, 'name'>) => name || 'ללא שם';

// Something to call them by, when there may be no name.
export const whoText = ({ name, email, phone }: Pick<Person, 'name' | 'email' | 'phone'>) =>
  name || email || displayPhone(phone ?? '');

export const peopleCount = (count: number) => (count === 1 ? 'אדם אחד' : `${count} אנשים`);

const REASONS: Record<RemovalReason, string> = {
  reply: 'השיבו "הסר" בוואטסאפ',
  button: 'לחצו על כפתור ההסרה',
  'email-unsubscribe': 'ביטלו את המייל',
  admin: 'הסרה ידנית',
  'whatsapp-settings': 'חסמו דיוור בוואטסאפ',
};

// For an email on its own, only that it was removed is on record.
export const reasonText = ({ reason }: NonNullable<Person['removed']>) => (reason && REASONS[reason]) || 'הוסרו מהמייל';

export const removedText = (removed: NonNullable<Person['removed']>, now: Date) =>
  `${reasonText(removed)}, ${formatWhen(removed.at, now, 'never')}`;

/** What someone who was not removed gets. */
export function getsText({ email, whatsapp }: Pick<Person, 'email' | 'whatsapp'>): string {
  if (!whatsapp) return 'רק מייל';
  return email ? 'וואטסאפ ומייל' : 'רק וואטסאפ';
}

export const cartText = ({ total }: NonNullable<Person['cart']>) => `סל פתוח, ${formatMoney(total)}`;
