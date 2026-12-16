import { describe, expect, it } from 'vitest';
import { applyName, emailProblems, fullSubject } from './content';
import type { EmailContent } from './types';

const ready: EmailContent = {
  name: 'חידות',
  subject: 'חידה לכל ערב',
  preheader: 'משהו קטן לערב',
  headline: 'חידה לכל ערב',
  body: 'שלום «שם פרטי», יש לנו חידה חדשה.',
  buttonLabel: 'לחידות',
  buttonUrl: 'https://www.kidcode.org.il/products/riddles',
  imageUrl: null,
};

describe('fullSubject', () => {
  it('adds the advertising prefix and trims', () => {
    expect(fullSubject(' חידה לכל ערב ', 'real')).toBe('פרסומת: חידה לכל ערב');
  });
  it('puts the test prefix before the advertising prefix', () => {
    expect(fullSubject('חידה', 'test')).toBe('בדיקה · פרסומת: חידה');
  });
});

describe('applyName', () => {
  it('replaces the token with the first name', () => {
    expect(applyName('היי «שם פרטי»,', 'דנה')).toBe('היי דנה,');
  });
  it('drops the token and the space before it when the name is blank', () => {
    expect(applyName('היי «שם פרטי»,', '  ')).toBe('היי,');
  });
});

describe('emailProblems', () => {
  it('accepts a complete email with optional fields empty', () => {
    expect(emailProblems({ ...ready, preheader: '', imageUrl: null, name: '' })).toEqual([]);
  });
  it('rejects a non-https button link', () => {
    expect(emailProblems({ ...ready, buttonUrl: 'http://kidcode.org.il' })).toEqual([
      { field: 'buttonUrl', text: 'הקישור צריך להתחיל ב-https://' },
    ]);
  });
  it('rejects a button label over 25 characters', () => {
    expect(emailProblems({ ...ready, buttonLabel: 'א'.repeat(26) })[0].field).toBe('buttonLabel');
  });
  it('reports a missing required field', () => {
    expect(emailProblems({ ...ready, subject: '' })[0]).toEqual({
      field: 'subject',
      text: 'צריך למלא את השדה הזה.',
    });
  });
  it('treats whitespace-only required fields as missing', () => {
    expect(emailProblems({ ...ready, body: '   ' })[0]).toEqual({
      field: 'body',
      text: 'צריך למלא את השדה הזה.',
    });
  });
  it('reports too-long text with the limit', () => {
    expect(emailProblems({ ...ready, subject: 'א'.repeat(121) })).toEqual([
      { field: 'subject', text: 'עד 120 תווים.' },
    ]);
  });
  it('lists problems in field order', () => {
    const fields = emailProblems({
      ...ready,
      name: 'א'.repeat(81),
      subject: '',
      headline: '',
    }).map((p) => p.field);
    expect(fields).toEqual(['subject', 'headline', 'name']);
  });
});
