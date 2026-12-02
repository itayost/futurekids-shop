import { describe, it, expect } from 'vitest';
import { bundleIndexFrom } from './bundle-selection';

// /bundle?selected=N is linked from posts and ads.
describe('bundleIndexFrom', () => {
  it.each([['0', 0], ['1', 1], ['2', 2]])('opens bundle %s', (param, index) =>
    expect(bundleIndexFrom(param)).toBe(index));

  it.each([[null], [''], ['abc'], ['9'], ['-1'], ['1.5'], ['2abc']])('falls back to the researchers bundle for %s', (param) =>
    expect(bundleIndexFrom(param)).toBe(1));
});
