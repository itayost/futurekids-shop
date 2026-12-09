import { describe, expect, it } from 'vitest';
import { CHECKOUT_CONSENT_TEXT } from './consent-text';

describe('CHECKOUT_CONSENT_TEXT', () => {
  it('is the exact checkbox wording stored with each consent', () => {
    expect(CHECKOUT_CONSENT_TEXT).toBe('שלחו לי תזכורות בוואטסאפ על ההזמנה שלי');
  });
});
