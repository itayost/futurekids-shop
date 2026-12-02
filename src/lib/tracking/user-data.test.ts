import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseUserData, saveUserData, takeUserData } from './user-data';

const EMAIL = 'a'.repeat(64);
const PHONE = 'b'.repeat(64);
const USER = { email_address: EMAIL, phone_number: PHONE };

let stored: Map<string, string>;

beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('parseUserData', () => {
  it('keeps the two hashes and nothing else', () => {
    expect(parseUserData({ ...USER, name: 'x' })).toEqual(USER);
  });

  it('keeps one hash when the other is missing', () => {
    expect(parseUserData({ email_address: EMAIL })).toEqual({ email_address: EMAIL });
  });

  it.each([
    ['nothing', null],
    ['a raw email', { email_address: 'someone@example.com' }],
    ['a raw phone', { phone_number: '0501234567' }],
    ['text', 'x'],
  ])('refuses %s', (_label, value) => {
    expect(parseUserData(value)).toBeNull();
  });
});

describe('saved user data', () => {
  it('comes back once for the same order', () => {
    saveUserData('order-1', USER);
    expect(takeUserData('order-1')).toEqual(USER);
    expect(takeUserData('order-1')).toBeNull();
    expect(stored.size).toBe(0);
  });

  it('is dropped when another order asks for it', () => {
    saveUserData('order-1', USER);
    expect(takeUserData('order-2')).toBeNull();
    expect(stored.size).toBe(0);
  });

  it('is nothing when the stored value is corrupt', () => {
    saveUserData('order-1', USER);
    for (const key of stored.keys()) stored.set(key, '{not json');
    expect(takeUserData('order-1')).toBeNull();
  });

  it('never breaks the page when the browser blocks storage', () => {
    vi.stubGlobal('sessionStorage', undefined);
    expect(() => saveUserData('order-1', USER)).not.toThrow();
    expect(takeUserData('order-1')).toBeNull();
  });
});
