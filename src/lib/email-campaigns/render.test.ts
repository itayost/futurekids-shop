import { describe, expect, it } from 'vitest';
import { renderCampaignEmail } from './render';
import type { EmailContent } from './types';

const BASE: EmailContent = {
  name: 'קמפיין',
  subject: 'חידה',
  preheader: '',
  headline: 'כותרת',
  body: 'גוף',
  buttonLabel: 'לקנייה',
  buttonUrl: 'https://www.kidcode.org.il/',
  imageUrl: null,
};

function render(partial: Partial<EmailContent> = {}, firstName = '', kind: 'real' | 'test' = 'real') {
  return renderCampaignEmail({
    content: { ...BASE, ...partial },
    firstName,
    links: { click: 'https://click.test/1', unsubscribe: 'https://unsub.test/1' },
    kind,
  });
}

describe('renderCampaignEmail', () => {
  it('always starts the subject with the prefix', () => {
    expect(render({ subject: 'חידה' }).subject).toBe('פרסומת: חידה');
  });

  it('sends a typed prefix once, in the subject and the title', () => {
    const { subject, html } = render({ subject: 'פרסומת: חידה' });
    expect(subject).toBe('פרסומת: חידה');
    expect(html).toContain('<title>פרסומת: חידה</title>');
    expect(render({ subject: 'פרסומת:חידה' }, '', 'test').subject).toBe('בדיקה · פרסומת: חידה');
  });

  it('puts the test prefix in front for a test send and changes nothing else', () => {
    const real = render({}, 'דנה');
    const test = render({}, 'דנה', 'test');
    expect(test.subject).toBe('בדיקה · פרסומת: חידה');
    expect(test.html).toBe(real.html);
    expect(test.text).toBe(real.text);
    expect(test.headers).toEqual(real.headers);
  });

  it('escapes everything the shop typed', () => {
    const { html } = render({ headline: '<b>"חידה"</b>', body: 'a & b' }, 'דנה <x>');
    expect(html).not.toContain('<b>"חידה"</b>');
    expect(html).toContain('&lt;b&gt;&quot;חידה&quot;&lt;/b&gt;');
    expect(html).toContain('a &amp; b');
  });

  it('escapes a first name with markup after applying it', () => {
    const { html } = render({ body: 'היי «שם פרטי»' }, 'דנה <x>"');
    expect(html).toContain('היי דנה &lt;x&gt;&quot;');
    expect(html).not.toContain('<x>');
  });

  it('turns blank lines into paragraphs and applies the first name', () => {
    const { html } = render({ body: 'היי «שם פרטי»,\n\nשורה שנייה' }, 'דנה');
    expect(html).toMatch(/<p [^>]*>היי דנה,<\/p>/);
    expect(html).toMatch(/<p [^>]*>שורה שנייה<\/p>/);
  });

  it('turns a single newline inside a paragraph into a line break', () => {
    const { html } = render({ body: 'שורה א\nשורה ב' });
    expect(html).toMatch(/<p [^>]*>שורה א<br>שורה ב<\/p>/);
  });

  it('applies the first name to the subject and headline', () => {
    const r = render({ subject: 'חידה ל«שם פרטי»', headline: 'שלום «שם פרטי»' }, 'דנה');
    expect(r.subject).toBe('פרסומת: חידה לדנה');
    expect(r.html).toContain('שלום דנה');
  });

  it('carries the footer, the hidden preheader and both links', () => {
    const { html, text } = render({ preheader: 'שורה קצרה' });
    for (const line of [
      'KidCode, ספרי מדע וטכנולוגיה לילדים',
      'kidcode.org.il',
      'קיבלת את המייל כי אישרת לקבל עדכונים מ-KidCode.',
      'להסרה מרשימת התפוצה',
    ]) {
      expect(html).toContain(line);
      expect(text).toContain(line);
    }
    expect(html).toContain('href="https://click.test/1"');
    expect(html).toContain('href="https://unsub.test/1"');
    expect(text).toContain('https://click.test/1');
    expect(text).toContain('https://unsub.test/1');
    expect(html).toMatch(/display:none[^>]*>שורה קצרה</);
  });

  it('is right to left Hebrew', () => {
    expect(render().html).toContain('<html dir="rtl" lang="he">');
  });

  it('puts the headline, paragraphs and button label in the text version', () => {
    const { text } = render({ headline: 'כותרת', body: 'א\n\nב', buttonLabel: 'לקנייה' });
    for (const part of ['כותרת', 'א', 'ב', 'לקנייה']) expect(text).toContain(part);
  });

  it('sets the one-click unsubscribe headers', () => {
    expect(render({}).headers).toEqual({
      'List-Unsubscribe': '<https://unsub.test/1>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  it('shows the image only when there is one, with the headline as its alt, not linked', () => {
    expect(render({ imageUrl: null }).html).not.toContain('<img');
    const { html } = render({ imageUrl: 'https://blob.test/a.png', headline: 'חידה לכל נר' });
    expect(html).toContain('alt="חידה לכל נר"');
    expect(html).not.toMatch(/<a [^>]*>\s*<img/);
  });
});
