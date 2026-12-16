import { describe, expect, it } from 'vitest';
import { appBaseUrl } from './app-url';

describe('appBaseUrl', () => {
  it('drops any trailing slash, so a path joined to it has exactly one', () => {
    expect(appBaseUrl({ NEXT_PUBLIC_APP_URL: 'https://www.kidcode.org.il/' })).toBe('https://www.kidcode.org.il');
    expect(appBaseUrl({ NEXT_PUBLIC_APP_URL: 'https://www.kidcode.org.il///' })).toBe('https://www.kidcode.org.il');
  });

  it('keeps an address without a trailing slash as it is, and trims spaces', () => {
    expect(appBaseUrl({ NEXT_PUBLIC_APP_URL: 'http://localhost:3000' })).toBe('http://localhost:3000');
    expect(appBaseUrl({ NEXT_PUBLIC_APP_URL: '  https://www.kidcode.org.il/ ' })).toBe('https://www.kidcode.org.il');
  });

  it('falls back to the shop address when the setting is missing, empty or only slashes', () => {
    for (const env of [{}, { NEXT_PUBLIC_APP_URL: '' }, { NEXT_PUBLIC_APP_URL: '  ' }, { NEXT_PUBLIC_APP_URL: '/' }]) {
      expect(appBaseUrl(env)).toBe('https://www.kidcode.org.il');
    }
  });
});
