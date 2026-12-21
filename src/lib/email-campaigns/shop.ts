// Footer facts for marketing email. The postal address is required by law on
// marketing email: while it is empty, test and real sends are refused.
export const SHOP_NAME_LINE = 'KidCode, ספרי מדע וטכנולוגיה לילדים';
export const SHOP_POSTAL_ADDRESS = 'אנדרי סחרוב 9, חיפה';
export const SHOP_SITE = 'kidcode.org.il';

export const SENDER_NOT_READY = 'השליחה עוד לא מוכנה: חסרים פרטי העסק או הגדרות של שירות המיילים.';

export interface SenderCheck {
  /** A real send to the club. False for a test send; a dry run sends nothing and needs no check. */
  real: boolean;
  address?: string;
  env?: Record<string, string | undefined>;
}

/**
 * Whether marketing email may go out, decided on the server. Every send needs
 * the postal address for the footer and UNSUBSCRIBE_SECRET, without which the
 * unsubscribe and click links do not verify (src/lib/unsubscribe.ts). A real
 * send also needs RESEND_WEBHOOK_SECRET, without which bounces and complaints
 * are never recorded. Looks only at whether each secret is set, never at its value.
 */
export function isSenderReady({ real, address = SHOP_POSTAL_ADDRESS, env = process.env }: SenderCheck): boolean {
  if (address.trim() === '') return false;
  if (!env.UNSUBSCRIBE_SECRET) return false;
  return !real || Boolean(env.RESEND_WEBHOOK_SECRET);
}
