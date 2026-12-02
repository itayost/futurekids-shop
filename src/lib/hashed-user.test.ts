import { describe, expect, it } from 'vitest';
import { hashedUserData, normalizePhone } from './hashed-user';

// The two examples in Meta's customer information parameters page.
const META_EMAIL_HASH = '62a14e44f765419d10fea99367361a727c12365e2520f32218d505ed9aa0f62f';
const META_PHONE_HASH = 'e323ec626319ca94ee8bff2e4c87cf613be6ea19919ed1364124e16807ab3176';

describe('normalizePhone', () => {
  it.each([
    ['a local mobile', '050-123 4567', '972501234567'],
    ['a mobile typed without its leading zero', '50-1234567', '972501234567'],
    ['an international prefix', '+972 50-1234567', '972501234567'],
    ['a zero kept after the country code', '+972 (0)50-1234567', '972501234567'],
    ['a 00 prefix', '00972501234567', '972501234567'],
    ['another country', '+1 (650) 555-1212', '16505551212'],
  ])('turns %s into digits with the country code', (_label, typed, expected) => {
    expect(normalizePhone(typed)).toBe(expected);
  });
});

describe('hashedUserData', () => {
  it("matches Meta's own example hashes", () => {
    expect(hashedUserData({ email: '  John_Smith@gmail.com ', phone: '+1 (650) 555-1212' })).toEqual({
      email_address: META_EMAIL_HASH,
      phone_number: META_PHONE_HASH,
    });
  });

  it('gives the same hash however the buyer typed the number', () => {
    const typed = (phone: string) => hashedUserData({ email: 'a@b.co', phone }).phone_number;
    expect(typed('050-1234567')).toBe(typed('+972501234567'));
  });

  it.each([
    ['text that is not an email', { email: 'none', phone: '0501234567' }, 'email_address'],
    ['an email that is not text', { email: 5, phone: '0501234567' }, 'email_address'],
    ['a number too short to be a phone', { email: 'a@b.co', phone: '12' }, 'phone_number'],
    ['a missing phone', { email: 'a@b.co', phone: undefined }, 'phone_number'],
  ])('leaves out %s', (_label, input, missing) => {
    expect(hashedUserData(input)).not.toHaveProperty(missing);
  });
});
