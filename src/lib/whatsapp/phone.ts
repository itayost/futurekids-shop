export type PhoneResult =
  | { ok: true; e164: string }
  | { ok: false; reason: string };

const MOBILE_PREFIXES = ['50', '51', '52', '53', '54', '55', '56', '57', '58', '59'];
const COUNTRY_CODE = '972';
/**
 * What people put between the digits, and what a paste from a chat or a contact
 * card adds unseen: spaces, brackets, every kind of dash, and invisible
 * characters such as direction marks.
 */
const SEPARATORS = /[\s().\p{Pd}\p{Cf}\u2212]/gu;
const MASK_VISIBLE_PREFIX = 6;
const MASK_VISIBLE_SUFFIX = 3;

/**
 * Orders store local Israeli numbers such as "0541234567". WhatsApp requires
 * E.164. Failure reasons deliberately omit the number so that logs stay free
 * of customer data.
 */
export function normalizeIsraeliMobile(raw: string | null | undefined): PhoneResult {
  if (!raw) return { ok: false, reason: 'empty' };

  const compact = raw.replace(SEPARATORS, '');

  let local: string;
  if (compact.startsWith(`+${COUNTRY_CODE}`)) local = `0${compact.slice(4)}`;
  else if (compact.startsWith(COUNTRY_CODE)) local = `0${compact.slice(3)}`;
  else local = compact;

  if (!/^0\d{9}$/.test(local)) return { ok: false, reason: 'not a 10-digit Israeli number' };
  if (!MOBILE_PREFIXES.includes(local.slice(1, 3))) {
    return { ok: false, reason: 'not an Israeli mobile prefix' };
  }

  return { ok: true, e164: `+${COUNTRY_CODE}${local.slice(1)}` };
}

/** Log-safe form of an E.164 number: "+972501234567" becomes "+97250***567". */
export function maskPhone(e164: string): string {
  return `${e164.slice(0, MASK_VISIBLE_PREFIX)}***${e164.slice(-MASK_VISIBLE_SUFFIX)}`;
}

/**
 * Digit-only forms an orders.phone value may take for an E.164 number:
 * international without the plus, then local with a leading zero.
 */
export function phoneMatchKeys(e164: string): string[] {
  const international = e164.replace(/^\+/, '');
  const local = international.startsWith(COUNTRY_CODE)
    ? `0${international.slice(COUNTRY_CODE.length)}`
    : international;
  return [international, local];
}
