import { describe, expect, it } from 'vitest';
import {
  CHECKOUT_CONSENT_TEXT,
  POPUP_CONSENT_TEXT,
  POPUP_PHONE_ERROR,
  POPUP_PHONE_HINT,
} from './consent-text';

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
