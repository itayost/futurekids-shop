import { describe, expect, it } from 'vitest';
import {
  CHECKOUT_CONSENT_TEXT,
  MARKETING_FOOTER_TEXT,
  POPUP_CONSENT_TEXT,
  POPUP_PHONE_ERROR,
  POPUP_PHONE_HINT,
} from './consent-text';
import { isOptOutMessage } from './opt-out-text';

describe('CHECKOUT_CONSENT_TEXT', () => {
  it('is the exact checkbox wording stored with each consent', () => {
    expect(CHECKOUT_CONSENT_TEXT).toBe('שלחו לי תזכורות בוואטסאפ על ההזמנה שלי');
  });
});

describe('popup copy', () => {
  it('is the exact consent line stored with each popup sign-up', () => {
    expect(POPUP_CONSENT_TEXT).toBe(
      'ההצטרפות כוללת קבלת דיוור מ-KidCode במייל, וגם בוואטסאפ אם הוספתם מספר. אפשר להסיר בכל עת.'
    );
  });
  it('has the exact phone hint', () => {
    expect(POPUP_PHONE_HINT).toBe('מבצעים וספרים חדשים ישירות לוואטסאפ. אפשר להסיר בכל עת.');
  });
  it('has the exact phone error', () => {
    expect(POPUP_PHONE_ERROR).toBe('זה לא נראה כמו מספר נייד. אפשר לתקן, או להשאיר ריק.');
  });
});

describe('MARKETING_FOOTER_TEXT', () => {
  it('is the exact footer, within the 60 characters Meta allows', () => {
    expect(MARKETING_FOOTER_TEXT).toBe('נשלח מ-KidCode. להסרה: הכפתור למטה או השיבו "הסר"');
    expect(MARKETING_FOOTER_TEXT.length).toBeLessThanOrEqual(60);
  });

  it('starts in Hebrew, so that the line runs right to left', () => {
    expect(MARKETING_FOOTER_TEXT).toMatch(/^[\u05d0-\u05ea]/);
  });

  it('asks for a reply that the webhook acts on', () => {
    const reply = /"([^"]+)"$/.exec(MARKETING_FOOTER_TEXT)?.[1] ?? '';
    expect(isOptOutMessage(reply)).toBe(true);
  });
});
