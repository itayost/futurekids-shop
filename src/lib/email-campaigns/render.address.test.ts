import { describe, expect, it, vi } from 'vitest';

// The footer once the shop's postal address is filled in. The order of the lines
// is the legal footer of the spec: name, postal address, site, why you got it,
// then the unsubscribe link.
vi.mock('./shop', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./shop')>()),
  SHOP_POSTAL_ADDRESS: '  רחוב הדוגמה 1, תל אביב  ',
}));

import { renderCampaignEmail } from './render';

const FOOTER = [
  'KidCode, ספרי מדע וטכנולוגיה לילדים',
  'רחוב הדוגמה 1, תל אביב',
  'kidcode.org.il',
  'קיבלת את המייל כי אישרת לקבל עדכונים מ-KidCode.',
  'להסרה מרשימת התפוצה',
];

const rendered = renderCampaignEmail({
  content: {
    name: 'קמפיין',
    subject: 'חידה',
    preheader: '',
    headline: 'כותרת',
    body: 'גוף',
    buttonLabel: 'לקנייה',
    buttonUrl: 'https://www.kidcode.org.il/',
    imageUrl: null,
  },
  firstName: '',
  links: { click: 'https://click.test/1', unsubscribe: 'https://unsub.test/1' },
  kind: 'real',
});

/** Each line's position in `text`, in footer order. */
const positions = (text: string) => FOOTER.map((line) => text.indexOf(line));

describe('renderCampaignEmail footer with the postal address', () => {
  it('puts the lines of the HTML footer in the legal order, the address trimmed', () => {
    const at = positions(rendered.html);
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(rendered.html).toContain('KidCode, ספרי מדע וטכנולוגיה לילדים<br>רחוב הדוגמה 1, תל אביב<br>kidcode.org.il');
  });

  it('puts the lines of the text footer in the same order, each on its own line', () => {
    const footer = rendered.text.slice(rendered.text.indexOf(FOOTER[0])).split('\n');
    expect(footer).toEqual([...FOOTER.slice(0, 4), 'להסרה מרשימת התפוצה: https://unsub.test/1']);
  });
});
