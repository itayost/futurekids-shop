import { describe, expect, it } from 'vitest';
import { isOptOutMessage, OPT_OUT_BUTTON_LABEL } from './opt-out-text';

describe('isOptOutMessage', () => {
  it.each([
    'הסר',
    'הסירו',
    'הסירי',
    'להסיר',
    'הסר אותי',
    'הסירו אותי',
    'ביטול הרשמה',
    'STOP',
    'stop',
    'Unsubscribe',
  ])('treats %s as an opt-out', (text) => {
    expect(isOptOutMessage(text)).toBe(true);
  });

  it('ignores surrounding whitespace and newlines', () => {
    expect(isOptOutMessage('  הסר \n')).toBe(true);
  });

  it('ignores Hebrew and straight quote marks around the word', () => {
    expect(isOptOutMessage('״הסר״')).toBe(true);
    expect(isOptOutMessage('"הסר"')).toBe(true);
    expect(isOptOutMessage("'הסר'")).toBe(true);
  });

  it('ignores a trailing full stop or exclamation mark', () => {
    expect(isOptOutMessage('הסר.')).toBe(true);
    expect(isOptOutMessage('הסר!')).toBe(true);
  });

  it.each([
    'תודה רבה',
    'מתי מגיעה ההזמנה שלי?',
    'רציתי להסיר את המוצר מהעגלה',
    'האם אפשר להזמין?',
    '',
  ])('does not treat %s as an opt-out', (text) => {
    expect(isOptOutMessage(text)).toBe(false);
  });
});

describe('the unsubscribe button label', () => {
  it('treats the opt-out button label as an opt-out', () => {
    expect(isOptOutMessage(OPT_OUT_BUTTON_LABEL)).toBe(true);
  });

  it('exposes the exact label used on the template button', () => {
    expect(OPT_OUT_BUTTON_LABEL).toBe('הסרה מרשימה');
    expect(isOptOutMessage('הסרה')).toBe(true);
  });
});

describe('isOptOutMessage, the ways people actually write it', () => {
  it('survives an invisible bidi mark from the keyboard', () => {
    expect(isOptOutMessage('הסר\u200f')).toBe(true);
    expect(isOptOutMessage('\u200fהסר')).toBe(true);
    expect(isOptOutMessage('\u202bהסר\u202c')).toBe(true);
  });

  it('survives an emoji', () => {
    expect(isOptOutMessage('הסר \u{1f64f}')).toBe(true);
    expect(isOptOutMessage('\u{1f64f} הסר')).toBe(true);
    expect(isOptOutMessage('הסירו אותי \u2764\ufe0f')).toBe(true);
  });

  it('accepts the second person', () => {
    expect(isOptOutMessage('תסיר אותי')).toBe(true);
    expect(isOptOutMessage('תסירו אותי')).toBe(true);
    expect(isOptOutMessage('תסירי אותי')).toBe(true);
    expect(isOptOutMessage('תסיר')).toBe(true);
  });

  it('accepts politeness around the request', () => {
    expect(isOptOutMessage('הסר אותי בבקשה')).toBe(true);
    expect(isOptOutMessage('בבקשה הסירו אותי')).toBe(true);
    expect(isOptOutMessage('אנא הסירו אותי מהרשימה')).toBe(true);
    expect(isOptOutMessage('נא להסיר')).toBe(true);
  });

  it('accepts naming the list they want off', () => {
    expect(isOptOutMessage('הסר אותי מהרשימה')).toBe(true);
    expect(isOptOutMessage('הסירו אותי מרשימת התפוצה')).toBe(true);
    expect(isOptOutMessage('הסר מהדיוור')).toBe(true);
  });

  it('accepts stating the intention rather than commanding', () => {
    expect(isOptOutMessage('אני רוצה להסיר')).toBe(true);
    expect(isOptOutMessage('רוצה להסיר')).toBe(true);
    expect(isOptOutMessage('תפסיק לשלוח')).toBe(true);
  });

  it('still ignores somebody talking about their cart or order', () => {
    expect(isOptOutMessage('רציתי להסיר את המוצר מהעגלה')).toBe(false);
    expect(isOptOutMessage('אפשר להסיר את הספר מההזמנה?')).toBe(false);
    expect(isOptOutMessage('איך מסירים את העטיפה')).toBe(false);
    expect(isOptOutMessage('תסיר לי את המשלוח מההזמנה בבקשה')).toBe(false);
  });

  it('still ignores ordinary replies', () => {
    expect(isOptOutMessage('תודה')).toBe(false);
    expect(isOptOutMessage('תודה \u{1f64f} חג שמח')).toBe(false);
    expect(isOptOutMessage('להזמין דרך האתר או דרכך')).toBe(false);
    expect(isOptOutMessage('')).toBe(false);
    expect(isOptOutMessage('\u{1f64f}')).toBe(false);
  });
});

describe('isOptOutMessage, asking in a sentence', () => {
  it.each([
    'תורידו אותי מהרשימה',
    'הורידו אותי',
    'תוריד אותי',
    'תפסיקו',
    'תפסיקו לשלוח לי הודעות',
    'אל תשלחו לי יותר',
    'אל תשלחו לי הודעות',
    'אל תשלחו לי יותר הודעות',
    'לא מעוניינת לקבל הודעות',
    'לא מעוניין לקבל הודעות',
    'היי, תסירו אותי בבקשה',
    'שלום, הסירו אותי מהרשימה',
    'אפשר להסיר אותי מהרשימה?',
  ])('treats %s as an opt-out', (text) => {
    expect(isOptOutMessage(text)).toBe(true);
  });

  it('accepts the other grammatical forms of the same sentences', () => {
    for (const text of [
      'תורידי אותי',
      'תפסיקי לשלוח לי הודעות',
      'אל תשלחי לי יותר הודעות',
      'אני לא מעוניינת לקבל הודעות',
      'אפשר להוריד אותי מהרשימה?',
    ]) {
      expect(isOptOutMessage(text)).toBe(true);
    }
  });

  it('accepts a greeting on its own line', () => {
    expect(isOptOutMessage('שלום\nהסר')).toBe(true);
    expect(isOptOutMessage('היי! אנא הסירו אותי')).toBe(true);
  });

  // This number is also the support line: these may be about an order.
  it.each([
    'אל תשלחו',
    'אל תשלחו לי',
    'לא מעוניינת',
    'לא מעוניין',
    'אל תשלחו את ההזמנה',
    'תפסיקו לשלוח את ההזמנה',
    'תורידו לי את המחיר',
    'אפשר להוריד את המחיר?',
    'רציתי להסיר את המוצר מהעגלה',
    'היי',
    'שלום',
    'תורידו',
    'תורידו לי',
    'אפשר להסיר?',
    'היי, אל תשלחו לי',
  ])('does not treat %s as an opt-out', (text) => {
    expect(isOptOutMessage(text)).toBe(false);
  });

  it('keeps every phrase of the first list, alone and with the words around it', () => {
    const first = [
      'הסר', 'הסירו', 'הסירי', 'תסיר', 'תסירו', 'תסירי', 'להסיר', 'הסרה', 'רוצה להסיר', 'אני רוצה להסיר',
      'ביטול הרשמה', 'בטל הרשמה', 'בטלו הרשמה', 'תפסיק לשלוח', 'תפסיקו לשלוח', 'stop', 'unsubscribe', 'remove',
    ];
    for (const phrase of first) {
      for (const text of [phrase, `${phrase} אותי מהרשימה`, `אנא ${phrase} לי`, `${phrase} מהדיוור בבקשה`]) {
        expect(isOptOutMessage(text), text).toBe(true);
      }
    }
  });
});
