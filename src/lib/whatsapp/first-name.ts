import { sanitizeTemplateParameter } from './client';

/** Meta rejects an empty text parameter. */
const FALLBACK_FIRST_NAME = 'לקוח/ה';
/**
 * The name typed at checkout goes into a message from the shop's number, so it
 * must read as a name: letters, combining marks, space, apostrophe, Hebrew
 * geresh and gershayim, and hyphen, up to 20 characters. No links, no digits.
 */
const PLAIN_FIRST_NAME = /^[\p{L}\p{M}' ׳״-]{1,20}$/u;

export function firstNameParameter(firstName: string): string {
  const name = sanitizeTemplateParameter(firstName);
  return PLAIN_FIRST_NAME.test(name) ? name : FALLBACK_FIRST_NAME;
}
