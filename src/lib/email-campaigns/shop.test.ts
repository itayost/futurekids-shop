import { afterEach, describe, expect, it, vi } from 'vitest';
import { SENDER_NOT_READY, SHOP_POSTAL_ADDRESS, isSenderReady } from './shop';

const ADDRESS = 'רחוב הדוגמה 1, תל אביב';
const ALL_SET = { UNSUBSCRIBE_SECRET: 'unsubscribe-test-secret', RESEND_WEBHOOK_SECRET: 'webhook-test-secret' };

const ready = (real: boolean, address: string, env: Record<string, string | undefined>) =>
  isSenderReady({ real, address, env });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isSenderReady', () => {
  it('lets a test send and a real send go once the address and both secrets are set', () => {
    expect(ready(false, ADDRESS, ALL_SET)).toBe(true);
    expect(ready(true, ADDRESS, ALL_SET)).toBe(true);
  });

  it('blocks a test send and a real send while the address is empty or blank', () => {
    for (const address of ['', '   ']) {
      expect(ready(false, address, ALL_SET)).toBe(false);
      expect(ready(true, address, ALL_SET)).toBe(false);
    }
  });

  it('blocks a test send and a real send without the unsubscribe secret', () => {
    for (const secret of [undefined, '']) {
      const env = { ...ALL_SET, UNSUBSCRIBE_SECRET: secret };
      expect(ready(false, ADDRESS, env)).toBe(false);
      expect(ready(true, ADDRESS, env)).toBe(false);
    }
  });

  it('blocks only a real send without the webhook secret', () => {
    for (const secret of [undefined, '']) {
      const env = { ...ALL_SET, RESEND_WEBHOOK_SECRET: secret };
      expect(ready(false, ADDRESS, env)).toBe(true);
      expect(ready(true, ADDRESS, env)).toBe(false);
    }
  });

  it('reads the server environment by default', () => {
    vi.stubEnv('UNSUBSCRIBE_SECRET', 'unsubscribe-test-secret');
    vi.stubEnv('RESEND_WEBHOOK_SECRET', '');
    expect(isSenderReady({ real: false, address: ADDRESS })).toBe(true);
    expect(isSenderReady({ real: true, address: ADDRESS })).toBe(false);
    vi.stubEnv('RESEND_WEBHOOK_SECRET', 'webhook-test-secret');
    expect(isSenderReady({ real: true, address: ADDRESS })).toBe(true);
  });
});

describe('SHOP_POSTAL_ADDRESS', () => {
  it('is the shop address, so a send needs only the secrets', () => {
    expect(SHOP_POSTAL_ADDRESS).toBe('אנדרי סחרוב 9, חיפה');
    expect(isSenderReady({ real: false, env: ALL_SET })).toBe(true);
    expect(isSenderReady({ real: true, env: ALL_SET })).toBe(true);
  });
});

describe('SENDER_NOT_READY', () => {
  it('names the missing details without any value', () => {
    expect(SENDER_NOT_READY).toBe('השליחה עוד לא מוכנה: חסרים פרטי העסק או הגדרות של שירות המיילים.');
  });
});
