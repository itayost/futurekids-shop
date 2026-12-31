import { describe, expect, test } from 'vitest';
import { buildWelcomeEmailHtml, welcomeEmailSubject, WELCOME_EMAIL_SUBJECT } from './welcome-email';
import type { ClubOffer } from './club-popup';

const UNSUB = 'https://www.kidcode.org.il/api/club/unsubscribe?e=abc&t=def';
const COUPON: ClubOffer = { kind: 'coupon', code: 'CLUB10' };
const SALE_OFFER: ClubOffer = { kind: 'sale' };

describe('buildWelcomeEmailHtml', () => {
  test('contains the coupon code', () => {
    const html = buildWelcomeEmailHtml({ offer: COUPON, unsubscribeUrl: UNSUB });
    expect(html).toContain('CLUB10');
  });

  test('is RTL Hebrew', () => {
    const html = buildWelcomeEmailHtml({ offer: COUPON, unsubscribeUrl: UNSUB });
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('lang="he"');
  });

  test('links to the shop and to unsubscribe', () => {
    const html = buildWelcomeEmailHtml({ offer: COUPON, unsubscribeUrl: UNSUB });
    expect(html).toContain('https://www.kidcode.org.il');
    expect(html).toContain(UNSUB);
  });

  test('uses the branded hero image with alt text', () => {
    const html = buildWelcomeEmailHtml({ offer: COUPON, unsubscribeUrl: UNSUB });
    expect(html).toContain('https://www.kidcode.org.il/emails/welcome.jpg');
    expect(html).toMatch(/<img[^>]+alt="[^"]+"/);
  });

  test('greets by first name when given', () => {
    const html = buildWelcomeEmailHtml({ firstName: 'דנה', offer: COUPON, unsubscribeUrl: UNSUB });
    expect(html).toContain('היי דנה!');
  });

  test('falls back to a generic greeting without a first name', () => {
    const html = buildWelcomeEmailHtml({ offer: COUPON, unsubscribeUrl: UNSUB });
    expect(html).toContain('היי!');
    expect(html).not.toContain('undefined');
  });

  test('escapes HTML in the first name', () => {
    const html = buildWelcomeEmailHtml({
      firstName: '<script>alert(1)</script>',
      offer: COUPON,
      unsubscribeUrl: UNSUB,
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('subject mentions the club', () => {
    expect(WELCOME_EMAIL_SUBJECT).toContain('KidCode');
  });
});

// Checkout rejects coupons during a sale, so the email must not hand one out.
describe('the welcome email during a sale', () => {
  const html = buildWelcomeEmailHtml({ offer: SALE_OFFER, unsubscribeUrl: UNSUB });

  test('carries no coupon code', () => {
    expect(html).not.toContain('CLUB10');
    expect(html).not.toContain('שדה הקופון');
  });

  // The client asked to keep the end date off the site and out of the email.
  test('offers the sale on the whole site, without an end date', () => {
    expect(html).toContain('מבצע תחילת שנה');
    expect(html).toContain('עד 15% הנחה על כל האתר');
    expect(html).not.toContain('בדצמבר');
  });

  test('has a subject that promises the sale, not a code', () => {
    expect(welcomeEmailSubject(SALE_OFFER)).toContain('מבצע תחילת שנה');
    expect(welcomeEmailSubject(SALE_OFFER)).not.toContain('קוד');
    expect(welcomeEmailSubject(COUPON)).toBe(WELCOME_EMAIL_SUBJECT);
  });

  test('still links to the shop and to unsubscribe', () => {
    expect(html).toContain('https://www.kidcode.org.il');
    expect(html).toContain(UNSUB);
  });
});
