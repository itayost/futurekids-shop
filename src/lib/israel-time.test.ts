import { describe, expect, it } from 'vitest';
import { israelDay } from './israel-time';

describe('israelDay', () => {
  it('turns over at midnight in Israel, in winter and in summer time', () => {
    expect(israelDay(new Date('2026-12-31T21:59:59Z'))).toBe('2026-12-31');
    expect(israelDay(new Date('2026-12-31T22:00:00Z'))).toBe('2027-01-01');
    expect(israelDay(new Date('2026-08-31T20:59:59Z'))).toBe('2026-08-31');
    expect(israelDay(new Date('2026-08-31T21:00:00Z'))).toBe('2026-09-01');
  });

  it('writes days that sort as text', () => {
    expect(israelDay(new Date('2026-03-05T12:00:00Z'))).toBe('2026-03-05');
  });
});
