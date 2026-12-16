/** The label on the unsubscribe quick-reply button of the reminder template. */
export const OPT_OUT_BUTTON_LABEL = 'הסרה מרשימה';

/** The same request in each grammatical form: every verb with every ending. */
const each = (verbs: string[], ...endings: string[]): string[] =>
  verbs.flatMap((verb) => endings.map((ending) => `${verb}${ending}`));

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
 *
 * This number is also the support line, so a sentence that may be about an order
 * ("אל תשלחו", "לא מעוניינת", "תורידו") needs the word that makes it about the
 * messages or the person. What is left out reaches the owner, who reads the
 * replies and can remove a number by hand.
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
  'stop',
  'unsubscribe',
  'remove',
  ...each(['תפסיק', 'תפסיקו', 'תפסיקי'], '', ' לשלוח', ' לשלוח הודעות', ' לשלוח לי הודעות'),
  ...each(['הורד', 'הורידו', 'הורידי', 'תוריד', 'תורידו', 'תורידי', 'להוריד'], ' אותי', ' אותנו'),
  ...each(['אפשר להסיר', 'אפשר להוריד'], ' אותי', ' אותנו'),
  ...each(['אל תשלח', 'אל תשלחו', 'אל תשלחי'], ' לי יותר', ' לי הודעות', ' לי יותר הודעות'),
  ...each(['לא מעוניין', 'לא מעוניינת', 'אני לא מעוניין', 'אני לא מעוניינת'], ' לקבל הודעות'),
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

/** Opens a message without changing it. A greeting alone stays, and matches nothing. */
const GREETING = /^(?:(?:היי|הי|שלום)[\s,.!]+)+/;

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
  const value = text
    .replace(INVISIBLE, '')
    .replace(EMOJI, ' ')
    .replace(QUOTE_MARKS, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(TRAILING_PUNCTUATION, '')
    .trim()
    .toLowerCase();

  // Politeness before the scope words: it can sit outside them.
  return value.replace(GREETING, '').replace(POLITENESS, '').trim();
}

/**
 * Peels the scope words one at a time and looks at each step: "הסר אותי מהרשימה"
 * has to lose both to land on the verb, while "תורידו אותי מהרשימה" is a request
 * only as long as it says "אותי".
 */
export function isOptOutMessage(text: string): boolean {
  if (!text) return false;

  let value = normalise(text);
  let previous = '';
  while (previous !== value) {
    if (OPT_OUT_PHRASES.has(value)) return true;
    previous = value;
    value = value.replace(SCOPE, '').trim();
  }
  return OPT_OUT_PHRASES.has(value.replace(POLITENESS, '').trim());
}
