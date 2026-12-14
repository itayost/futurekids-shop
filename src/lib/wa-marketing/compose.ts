/**
 * Pure rules for a marketing message. It runs on the server and inside the
 * editor page in the browser, so it imports nothing from Node, the database
 * or React.
 */

export const NAME_TOKEN = '«שם פרטי»';
export const EXAMPLE_NAME = 'דנה';
/** Meta takes an image up to 4,000,000 bytes; a Vercel Function accepts a 4.5 MB request. */
export const MAX_IMAGE_BYTES = 4_000_000;
export const LIMITS = { title: 60, body: 1024, buttonLabel: 25, buttonUrl: 2000 } as const;

const META_NAME_PARAM = '{{1}}';
const ISRAEL_TIME_ZONE = 'Asia/Jerusalem';
const RANDOM_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const RANDOM_LENGTH = 6;

export interface MessageDraft {
  title: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
}

export interface DraftProblem {
  field: keyof MessageDraft | 'image';
  text: string;
}

const TEXT = {
  titleMissing: 'צריך שם להודעה. הוא מופיע רק כאן, לא ללקוחות.',
  titleLong: 'השם ארוך מדי: עד 60 תווים.',
  bodyMissing: 'צריך לכתוב את ההודעה.',
  bodyLong: 'ההודעה ארוכה מדי: עד 1,024 תווים.',
  nameAtEdge: 'השם הפרטי לא יכול לפתוח או לסגור את ההודעה. אפשר להוסיף לפניו "היי".',
  nameTwice: 'אפשר להוסיף את השם הפרטי פעם אחת.',
  braces: 'אי אפשר להשתמש בסימנים {{ }}.',
  duplicate: 'כבר יש הודעה עם הטקסט הזה. Meta דורשת טקסט שונה בכל הודעה.',
  labelMissing: 'צריך לכתוב מה יהיה על הכפתור.',
  urlMissing: 'צריך לבחור לאן הכפתור מוביל.',
  labelLong: 'הכיתוב על הכפתור ארוך מדי: עד 25 תווים.',
  urlScheme: 'הקישור צריך להתחיל ב-https://',
  urlLong: 'הקישור ארוך מדי: עד 2,000 תווים.',
} as const;

export function usesName(body: string): boolean {
  return body.includes(NAME_TOKEN);
}

/** The text Meta gets: trimmed, 3+ newlines become 2, every name token becomes {{1}}. */
export function toMetaBody(body: string): string {
  return body
    .replace(/\r\n/g, '\n')
    .trim()
    .replace(/\n{3,}/g, '\n\n')
    .split(NAME_TOKEN)
    .join(META_NAME_PARAM);
}

export function toPreviewBody(body: string): string {
  return body.split(NAME_TOKEN).join(EXAMPLE_NAME);
}

function hasBraces(text: string): boolean {
  return text.includes('{{') || text.includes('}}');
}

function isHttpsUrl(value: string): boolean {
  if (!value.startsWith('https://')) return false;
  try {
    return new URL(value).hostname.length > 0;
  } catch {
    return false;
  }
}

function checkTitle(title: string): DraftProblem[] {
  const trimmed = title.trim();
  if (trimmed === '') return [{ field: 'title', text: TEXT.titleMissing }];
  if (trimmed.length > LIMITS.title) return [{ field: 'title', text: TEXT.titleLong }];
  return [];
}

function checkBody(body: string, existingBodies: string[]): DraftProblem[] {
  const trimmed = body.trim();
  if (trimmed === '') return [{ field: 'body', text: TEXT.bodyMissing }];

  const metaBody = toMetaBody(body);
  const tokenCount = trimmed.split(NAME_TOKEN).length - 1;
  const problems: string[] = [];

  if (metaBody.length > LIMITS.body) problems.push(TEXT.bodyLong);
  if (trimmed.startsWith(NAME_TOKEN) || trimmed.endsWith(NAME_TOKEN)) problems.push(TEXT.nameAtEdge);
  if (tokenCount > 1) problems.push(TEXT.nameTwice);
  if (hasBraces(body)) problems.push(TEXT.braces);
  if (existingBodies.includes(metaBody)) problems.push(TEXT.duplicate);

  return problems.map((text) => ({ field: 'body' as const, text }));
}

function checkButton(draft: MessageDraft, bodyHasBraces: boolean): DraftProblem[] {
  const label = draft.buttonLabel.trim();
  const url = draft.buttonUrl.trim();
  if (label === '' && url === '') return [];

  const ofLabel: string[] = [];
  if (label === '') ofLabel.push(TEXT.labelMissing);
  if (label.length > LIMITS.buttonLabel) ofLabel.push(TEXT.labelLong);

  const ofUrl: string[] = [];
  if (url === '') ofUrl.push(TEXT.urlMissing);
  if (url !== '' && !isHttpsUrl(url)) ofUrl.push(TEXT.urlScheme);
  if (url.length > LIMITS.buttonUrl) ofUrl.push(TEXT.urlLong);
  // The braces rule is reported once, on the body when it is broken there.
  if (!bodyHasBraces && hasBraces(url)) ofUrl.push(TEXT.braces);

  return [
    ...ofLabel.map((text) => ({ field: 'buttonLabel' as const, text })),
    ...ofUrl.map((text) => ({ field: 'buttonUrl' as const, text })),
  ];
}

/** existingBodies are toMetaBody() texts of messages already sent to Meta. */
export function checkDraft(draft: MessageDraft, existingBodies: string[]): DraftProblem[] {
  return [
    ...checkTitle(draft.title),
    ...checkBody(draft.body, existingBodies),
    ...checkButton(draft, hasBraces(draft.body)),
  ];
}

function israelDateStamp(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ISRAEL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}${part('month')}${part('day')}`;
}

function randomSuffix(): string {
  const limit = 256 - (256 % RANDOM_CHARS.length);
  let out = '';
  while (out.length < RANDOM_LENGTH) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(RANDOM_LENGTH));
    for (const byte of bytes) {
      if (byte < limit && out.length < RANDOM_LENGTH) out += RANDOM_CHARS[byte % RANDOM_CHARS.length];
    }
  }
  return out;
}

/** wa_20261220_k3x9ab: the date in Israel, then six random characters. */
export function metaTemplateName(now: Date, random: () => string = randomSuffix): string {
  return `wa_${israelDateStamp(now)}_${random()}`;
}
