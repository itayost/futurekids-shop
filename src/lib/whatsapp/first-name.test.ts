import { describe, expect, it } from 'vitest';
import { firstNameParameter } from './first-name';

describe('firstNameParameter', () => {
  it('keeps a plain Hebrew name', () => {
    expect(firstNameParameter('דנה')).toBe('דנה');
  });

  it('falls back for an empty name', () => {
    expect(firstNameParameter('')).toBe('לקוח/ה');
  });

  it('falls back for a link', () => {
    expect(firstNameParameter('http://x')).toBe('לקוח/ה');
  });

  it('falls back for a name of 21 letters', () => {
    expect(firstNameParameter('א'.repeat(21))).toBe('לקוח/ה');
  });

  it('keeps a name of 20 letters', () => {
    expect(firstNameParameter('א'.repeat(20))).toBe('א'.repeat(20));
  });
});
