import { describe, expect, it } from 'vitest';
import { sanitizeUrl } from './page-url';

describe('sanitizeUrl', () => {
  it('drops the order and payment ids from the payment success page', () => {
    expect(sanitizeUrl('https://www.kidcode.org.il/payment/success?orderId=abc&payment_id=1&doc_id=2')).toBe(
      'https://www.kidcode.org.il/payment/success'
    );
  });

  it('keeps campaign and click-id parameters', () => {
    expect(
      sanitizeUrl('https://www.kidcode.org.il/bundle?utm_source=fb&utm_campaign=hanukkah&gclid=g1&fbclid=f1')
    ).toBe('https://www.kidcode.org.il/bundle?utm_source=fb&utm_campaign=hanukkah&gclid=g1&fbclid=f1');
  });

  it('drops any other parameter, such as an email or a token', () => {
    expect(sanitizeUrl('https://www.kidcode.org.il/?email=a%40b.co&token=xyz&utm_medium=email')).toBe(
      'https://www.kidcode.org.il/?utm_medium=email'
    );
  });

  it('drops the fragment', () => {
    expect(sanitizeUrl('https://www.kidcode.org.il/#books')).toBe('https://www.kidcode.org.il/');
  });

  it('returns an empty string for an empty or unparseable URL', () => {
    expect(sanitizeUrl('')).toBe('');
    expect(sanitizeUrl('not a url')).toBe('');
  });
});
