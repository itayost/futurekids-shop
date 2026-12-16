// Footer facts for marketing email. The postal address is required by law on
// marketing email: while it is empty, test and real sends are refused.
export const SHOP_NAME_LINE = 'KidCode, ספרי מדע וטכנולוגיה לילדים';
export const SHOP_POSTAL_ADDRESS = '';
export const SHOP_SITE = 'kidcode.org.il';

export const SENDER_NOT_READY =
  'חסרה כתובת החנות לתחתית המייל, ובלעדיה אסור לשלוח מייל שיווקי. צריך להוסיף אותה לפני השליחה.';

export function isSenderReady(address: string = SHOP_POSTAL_ADDRESS): boolean {
  return address.trim() !== '';
}
