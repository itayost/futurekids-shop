/** The label on the unsubscribe quick-reply button of the reminder template. */
export const OPT_OUT_BUTTON_LABEL = 'הסרה מרשימה';

/**
 * Opt-out phrases, matched against the whole normalised message.
 *
 * Matching is whole-message on purpose. A substring match would treat
 * "רציתי להסיר את המוצר מהעגלה" as an unsubscribe, which is a customer asking
 * about their cart, not asking to leave.
 *
 * The cost asymmetry runs the other way for near-misses: a false positive
 * loses one marketing recipient, a false negative earns a complaint to Meta.
 * That is why the list covers the plural, feminine and infinitive forms.
 */
const OPT_OUT_PHRASES = new Set([
  'הסר',
  'הסירו',
  'הסירי',
  'תסיר',
  'תסירו',
  'תסירי',
  'להסיר',
  'הסרה',
  'רוצה להסיר',
  'אני רוצה להסיר',
  'ביטול הרשמה',
  'בטל הרשמה',
  'בטלו הרשמה',
  'תפסיק לשלוח',
  'תפסיקו לשלוח',
  'stop',
  'unsubscribe',
  'remove',
]);

/** Hebrew geresh and gershayim, plus straight and curly quotes. */
const QUOTE_MARKS = /[׳״"'“”‘’]/g;
const TRAILING_PUNCTUATION = /[.!?,;:]+$/;

/**
 * Bidi controls, zero-width joiners and the byte order mark.
 *
 * Hebrew keyboards and copy-paste insert these freely and they are invisible, so
 * a message that reads exactly "הסר" can carry one and miss an exact-phrase
 * match. The cost is a customer who asked to leave and did not.
 */
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

/** Pictographs and their variation selectors. Digits are deliberately untouched. */
const EMOJI = /[\p{Extended_Pictographic}\u{1f3fb}-\u{1f3ff}]️?/gu;

/** Stripped from either end. They soften the request without changing it. */
const POLITENESS = /^(?:אנא|בבקשה|נא)\s+|\s+(?:בבקשה|תודה|please)$/g;

/**
 * What they want off, when they name it. Peeled one at a time so that
 * "הסירו אותי מרשימת התפוצה" reduces to "הסירו" rather than needing its own
 * entry, and so the phrase list stays a list of verbs instead of a cross product.
 */
const SCOPE =
  /\s+(?:אותי|אותנו|לי|מהרשימה|מרשימה|מהרשימות|מרשימת התפוצה|מהתפוצה|מהדיוור|מהמאגר)$/;

function normalise(text: string): string {
  let value = text
    .replace(INVISIBLE, '')
    .replace(EMOJI, ' ')
    .replace(QUOTE_MARKS, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(TRAILING_PUNCTUATION, '')
    .trim()
    .toLowerCase();

  // Politeness first: it can sit outside the scope words.
  value = value.replace(POLITENESS, '').trim();

  // Then peel the scope words until nothing more comes off.
  // "הסר אותי מהרשימה" loses two suffixes and lands on the verb.
  let previous = '';
  while (previous !== value) {
    previous = value;
    value = value.replace(SCOPE, '').trim();
  }

  return value.replace(POLITENESS, '').trim();
}

export function isOptOutMessage(text: string): boolean {
  if (!text) return false;
  return OPT_OUT_PHRASES.has(normalise(text));
}
