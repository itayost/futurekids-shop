import { describe, expect, it } from 'vitest';
import { maskPhone, normalizeIsraeliMobile, phoneMatchKeys } from './phone';

describe('normalizeIsraeliMobile', () => {
  it('converts a plain local mobile number', () => {
    expect(normalizeIsraeliMobile('0541234567')).toEqual({ ok: true, e164: '+972541234567' });
  });

  it('strips dashes, spaces and parentheses', () => {
    expect(normalizeIsraeliMobile('054-123 4567')).toEqual({ ok: true, e164: '+972541234567' });
  });

  it('passes through an already-normalised number', () => {
    expect(normalizeIsraeliMobile('+972541234567')).toEqual({ ok: true, e164: '+972541234567' });
  });

  it('handles a country code without the plus', () => {
    expect(normalizeIsraeliMobile('972541234567')).toEqual({ ok: true, e164: '+972541234567' });
  });

  it('accepts every valid mobile prefix', () => {
    for (const prefix of ['050', '051', '052', '053', '054', '055', '056', '057', '058', '059']) {
      expect(normalizeIsraeliMobile(`${prefix}1234567`).ok).toBe(true);
    }
  });

  it('rejects a landline', () => {
    expect(normalizeIsraeliMobile('039876543')).toEqual({
      ok: false,
      reason: 'not a 10-digit Israeli number',
    });
  });

  it('rejects a non-mobile prefix of the right length', () => {
    expect(normalizeIsraeliMobile('0312345678')).toEqual({
      ok: false,
      reason: 'not an Israeli mobile prefix',
    });
  });

  it('rejects empty and nullish input', () => {
    expect(normalizeIsraeliMobile('')).toEqual({ ok: false, reason: 'empty' });
    expect(normalizeIsraeliMobile(null)).toEqual({ ok: false, reason: 'empty' });
    expect(normalizeIsraeliMobile(undefined)).toEqual({ ok: false, reason: 'empty' });
  });

  it('rejects non-numeric junk', () => {
    expect(normalizeIsraeliMobile('not a phone').ok).toBe(false);
  });

  it('never leaks the number in the failure reason', () => {
    const result = normalizeIsraeliMobile('0312345678');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).not.toContain('1234');
  });
});

describe('maskPhone', () => {
  it('masks all but the prefix and the last three digits', () => {
    expect(maskPhone('+972501234567')).toBe('+97250***567');
  });
});

describe('phoneMatchKeys', () => {
  it('gives both digit forms an order phone may be stored in', () => {
    expect(phoneMatchKeys('+972501234567')).toEqual(['972501234567', '0501234567']);
  });
});
