import { describe, expect, it } from 'vitest';
import {
  EXAMPLE_NAME,
  LIMITS,
  NAME_TOKEN,
  checkDraft,
  metaTemplateName,
  toMetaBody,
  toPreviewBody,
  usesName,
  type DraftProblem,
  type MessageDraft,
} from './compose';

const GOOD: MessageDraft = {
  title: 'מבצע חורף',
  body: `היי ${NAME_TOKEN}, יש לנו הצעה חדשה בשבילך`,
  buttonLabel: 'לחנות',
  buttonUrl: 'https://kidcode.org.il/shop',
};
const NO_BUTTON: MessageDraft = { ...GOOD, buttonLabel: '', buttonUrl: '' };
const draft = (over: Partial<MessageDraft>): MessageDraft => ({ ...GOOD, ...over });
const p = (field: DraftProblem['field'], text: string): DraftProblem => ({ field, text });

const MISSING_TITLE = p('title', 'צריך שם להודעה. הוא מופיע רק כאן, לא ללקוחות.');
const LONG_TITLE = p('title', 'השם ארוך מדי: עד 60 תווים.');
const MISSING_BODY = p('body', 'צריך לכתוב את ההודעה.');
const LONG_BODY = p('body', 'ההודעה ארוכה מדי: עד 1,024 תווים.');
const EDGE_NAME = p('body', 'השם הפרטי לא יכול לפתוח או לסגור את ההודעה. אפשר להוסיף לפניו "היי".');
const TWICE_NAME = p('body', 'אפשר להוסיף את השם הפרטי פעם אחת.');
const BRACES_BODY = p('body', 'אי אפשר להשתמש בסימנים {{ }}.');
const BRACES_LINK = p('buttonUrl', 'אי אפשר להשתמש בסימנים {{ }}.');
const DUPLICATE = p('body', 'כבר יש הודעה עם הטקסט הזה. Meta דורשת טקסט שונה בכל הודעה.');
const NEEDS_LABEL = p('buttonLabel', 'צריך לכתוב מה יהיה על הכפתור.');
const NEEDS_URL = p('buttonUrl', 'צריך לבחור לאן הכפתור מוביל.');
const LONG_LABEL = p('buttonLabel', 'הכיתוב על הכפתור ארוך מדי: עד 25 תווים.');
const BAD_URL = p('buttonUrl', 'הקישור צריך להתחיל ב-https://');
const LONG_URL = p('buttonUrl', 'הקישור ארוך מדי: עד 2,000 תווים.');

describe('checkDraft', () => {
  it('accepts a good draft with a button', () => {
    expect(checkDraft(GOOD, [])).toEqual([]);
  });

  it('accepts a good draft without a button', () => {
    expect(checkDraft(NO_BUTTON, [])).toEqual([]);
  });

  it('accepts a body that never uses the name', () => {
    expect(checkDraft(draft({ body: 'שלום לכולם' }), [])).toEqual([]);
  });

  it('asks for a title when it is empty or only spaces', () => {
    expect(checkDraft(draft({ title: '' }), [])).toEqual([MISSING_TITLE]);
    expect(checkDraft(draft({ title: '   ' }), [])).toEqual([MISSING_TITLE]);
  });

  it('allows a title of exactly 60 and rejects 61', () => {
    expect(checkDraft(draft({ title: 'א'.repeat(LIMITS.title) }), [])).toEqual([]);
    expect(checkDraft(draft({ title: 'א'.repeat(61) }), [])).toEqual([LONG_TITLE]);
  });

  it('does not count spaces around the title', () => {
    expect(checkDraft(draft({ title: `  ${'א'.repeat(60)}  ` }), [])).toEqual([]);
  });

  it('asks for a body when it is empty or only spaces, and nothing else about it', () => {
    expect(checkDraft(draft({ body: '' }), [])).toEqual([MISSING_BODY]);
    expect(checkDraft(draft({ body: ' \n ' }), [])).toEqual([MISSING_BODY]);
  });

  it('allows a body of exactly 1,024 and rejects 1,025 after toMetaBody', () => {
    expect(checkDraft(draft({ body: 'א'.repeat(LIMITS.body) }), [])).toEqual([]);
    expect(checkDraft(draft({ body: 'א'.repeat(1025) }), [])).toEqual([LONG_BODY]);
  });

  it('counts the body after the name becomes {{1}}', () => {
    // 4 fixed characters around the placeholder, so 1,024 once the token is swapped
    const filler = 'א'.repeat(LIMITS.body - '{{1}}'.length - 4);
    expect(checkDraft(draft({ body: `ב${filler} ${NAME_TOKEN} ג` }), [])).toEqual([]);
    expect(checkDraft(draft({ body: `ב${filler}א ${NAME_TOKEN} ג` }), [])).toEqual([LONG_BODY]);
  });

  it('rejects the name at the start or the end, also with spaces around it', () => {
    expect(checkDraft(draft({ body: `${NAME_TOKEN} שלום` }), [])).toEqual([EDGE_NAME]);
    expect(checkDraft(draft({ body: `שלום ${NAME_TOKEN}` }), [])).toEqual([EDGE_NAME]);
    expect(checkDraft(draft({ body: `  ${NAME_TOKEN} שלום` }), [])).toEqual([EDGE_NAME]);
    expect(checkDraft(draft({ body: `שלום ${NAME_TOKEN}  \n` }), [])).toEqual([EDGE_NAME]);
  });

  it('rejects the name twice, once', () => {
    expect(checkDraft(draft({ body: `היי ${NAME_TOKEN}, שלום ${NAME_TOKEN} ועוד` }), [])).toEqual([
      TWICE_NAME,
    ]);
  });

  it('reports the name at both edges and twice as two separate rules', () => {
    expect(checkDraft(draft({ body: `${NAME_TOKEN} שלום ${NAME_TOKEN}` }), [])).toEqual([
      EDGE_NAME,
      TWICE_NAME,
    ]);
  });

  it('rejects {{ or }} in the body, once', () => {
    expect(checkDraft(draft({ body: 'היי {{1}} שלום' }), [])).toEqual([BRACES_BODY]);
    expect(checkDraft(draft({ body: 'היי }} שלום {{ ועוד' }), [])).toEqual([BRACES_BODY]);
    expect(checkDraft(draft({ body: 'היי {{ שלום' }), [])).toEqual([BRACES_BODY]);
    expect(checkDraft(draft({ body: 'היי }} שלום' }), [])).toEqual([BRACES_BODY]);
  });

  it('rejects {{ or }} in the link', () => {
    expect(checkDraft(draft({ buttonUrl: 'https://kidcode.org.il/{{1}}' }), [])).toEqual([
      BRACES_LINK,
    ]);
    expect(checkDraft(draft({ buttonUrl: 'https://kidcode.org.il/a}}b' }), [])).toEqual([
      BRACES_LINK,
    ]);
  });

  it('reports the braces rule once when body and link both break it', () => {
    const out = checkDraft(
      draft({ body: 'היי {{ שלום', buttonUrl: 'https://kidcode.org.il/{{' }),
      [],
    );
    expect(out).toEqual([BRACES_BODY]);
  });

  it('rejects a body equal to an existing message after toMetaBody', () => {
    const existing = toMetaBody(GOOD.body);
    expect(checkDraft(GOOD, [existing])).toEqual([DUPLICATE]);
    expect(checkDraft(draft({ body: `  ${GOOD.body}\n\n\n` }), [existing])).toEqual([DUPLICATE]);
  });

  it('accepts a body that differs from every existing message', () => {
    expect(checkDraft(GOOD, ['טקסט אחר לגמרי', 'עוד אחד'])).toEqual([]);
  });

  it('does not call an empty body a duplicate', () => {
    expect(checkDraft(draft({ body: '' }), [''])).toEqual([MISSING_BODY]);
  });

  it('asks for both label and link when only one is given', () => {
    expect(checkDraft(draft({ buttonUrl: '' }), [])).toEqual([NEEDS_URL]);
    expect(checkDraft(draft({ buttonLabel: '' }), [])).toEqual([NEEDS_LABEL]);
    expect(checkDraft(draft({ buttonLabel: '  ', buttonUrl: '  ' }), [])).toEqual([]);
  });

  it('allows a label of exactly 25 and rejects 26', () => {
    expect(checkDraft(draft({ buttonLabel: 'א'.repeat(LIMITS.buttonLabel) }), [])).toEqual([]);
    expect(checkDraft(draft({ buttonLabel: 'א'.repeat(26) }), [])).toEqual([LONG_LABEL]);
  });

  it('rejects a link that is not https', () => {
    expect(checkDraft(draft({ buttonUrl: 'http://kidcode.org.il' }), [])).toEqual([BAD_URL]);
    expect(checkDraft(draft({ buttonUrl: 'javascript:alert(1)' }), [])).toEqual([BAD_URL]);
    expect(checkDraft(draft({ buttonUrl: 'kidcode.org.il' }), [])).toEqual([BAD_URL]);
    expect(checkDraft(draft({ buttonUrl: 'https://' }), [])).toEqual([BAD_URL]);
  });

  it('does not count spaces around the link or the label', () => {
    expect(
      checkDraft(draft({ buttonLabel: ' לחנות ', buttonUrl: '  https://kidcode.org.il/x  ' }), []),
    ).toEqual([]);
  });

  it('allows a link of exactly 2,000 and rejects 2,001', () => {
    const base = 'https://kidcode.org.il/';
    expect(
      checkDraft(draft({ buttonUrl: base + 'a'.repeat(LIMITS.buttonUrl - base.length) }), []),
    ).toEqual([]);
    expect(
      checkDraft(draft({ buttonUrl: base + 'a'.repeat(2001 - base.length) }), []),
    ).toEqual([LONG_URL]);
  });

  it('returns problems in the order title, body, button', () => {
    const out = checkDraft(
      { title: '', body: '', buttonLabel: 'לחנות', buttonUrl: '' },
      [],
    );
    expect(out).toEqual([MISSING_TITLE, MISSING_BODY, NEEDS_URL]);
  });

  it('skips the button checks for a draft without label and link', () => {
    expect(checkDraft(NO_BUTTON, [])).toEqual([]);
  });
});

describe('usesName', () => {
  it('is true only for the whole token', () => {
    expect(usesName(`היי ${NAME_TOKEN}, שלום`)).toBe(true);
    expect(usesName('היי שם פרטי, שלום')).toBe(false);
    expect(usesName('היי «שם פרטי, שלום')).toBe(false);
  });
});

describe('toMetaBody', () => {
  it('turns the token into {{1}}', () => {
    expect(toMetaBody('היי «שם פרטי», שלום')).toBe('היי {{1}}, שלום');
  });

  it('replaces every occurrence', () => {
    expect(toMetaBody(`${NAME_TOKEN} ו${NAME_TOKEN}`)).toBe('{{1}} ו{{1}}');
  });

  it('trims the text', () => {
    expect(toMetaBody('  שלום  \n')).toBe('שלום');
  });

  it('turns three or more newlines into two', () => {
    expect(toMetaBody('א\n\n\nב')).toBe('א\n\nב');
    expect(toMetaBody('א\n\n\n\n\nב')).toBe('א\n\nב');
    expect(toMetaBody('א\n\nב')).toBe('א\n\nב');
    expect(toMetaBody('א\nב')).toBe('א\nב');
  });

  it('treats a Windows line end as one line end', () => {
    expect(toMetaBody('א\r\n\r\n\r\nב')).toBe('א\n\nב');
    expect(toMetaBody('א\r\nב')).toBe('א\nב');
  });
});

describe('toPreviewBody', () => {
  it('shows the example name in place of the token', () => {
    expect(EXAMPLE_NAME).toBe('דנה');
    expect(toPreviewBody(`היי ${NAME_TOKEN}, שלום ${NAME_TOKEN}`)).toBe('היי דנה, שלום דנה');
  });
});

describe('metaTemplateName', () => {
  it('has the shape wa_YYYYMMDD_xxxxxx', () => {
    expect(metaTemplateName(new Date())).toMatch(/^wa_\d{8}_[a-z0-9]{6}$/);
  });

  it('uses the date in Israel', () => {
    const fixed = () => 'abc123';
    expect(metaTemplateName(new Date('2026-12-20T22:30:00Z'), fixed)).toBe('wa_20261221_abc123');
    expect(metaTemplateName(new Date('2026-12-20T12:00:00Z'), fixed)).toBe('wa_20261220_abc123');
  });

  it('differs between calls', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const names = new Set(Array.from({ length: 20 }, () => metaTemplateName(now)));
    expect(names.size).toBeGreaterThan(1);
  });
});
