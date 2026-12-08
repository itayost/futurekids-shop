import { describe, expect, it } from 'vitest';
import { firstDueAt, gapBeforeStep, newRestoreToken } from './steps';

describe('cart sequence timing', () => {
  it('sends step 1 fifteen minutes after the order', () => {
    expect(firstDueAt(new Date('2026-10-12T10:00:00Z')).toISOString()).toBe('2026-10-12T10:15:00.000Z');
  });

  it('spaces the later steps from the previous send', () => {
    expect(gapBeforeStep(2)).toBe(45 * 60_000);
    expect(gapBeforeStep(3)).toBe(2 * 3_600_000);
  });

  it('has no gap for a step that does not exist', () => {
    expect(() => gapBeforeStep(1)).toThrow();
    expect(() => gapBeforeStep(4)).toThrow();
  });
});

describe('newRestoreToken', () => {
  it('is url-safe, 22 characters and unique per call', () => {
    const a = newRestoreToken();
    const b = newRestoreToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(b).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});
