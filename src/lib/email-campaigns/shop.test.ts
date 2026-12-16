import { describe, expect, it } from 'vitest';
import { isSenderReady } from './shop';

describe('isSenderReady', () => {
  it('is false for an empty or blank address', () => {
    expect(isSenderReady('')).toBe(false);
    expect(isSenderReady('   ')).toBe(false);
  });
  it('is true once an address is given', () => {
    expect(isSenderReady('רחוב הדוגמה 1, תל אביב')).toBe(true);
  });
});
