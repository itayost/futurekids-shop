// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POPUP_DELAY_MS, type ClubOffer } from '@/lib/club-popup';
import {
  POPUP_CONSENT_TEXT,
  POPUP_PHONE_ERROR,
  POPUP_PHONE_HINT,
} from '@/lib/whatsapp/consent-text';

const offer = vi.hoisted(() => ({ current: { kind: 'coupon', code: 'CLUB10' } as ClubOffer }));

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
vi.mock('@/lib/consent', () => ({ getConsent: () => 'accepted' }));
vi.mock('@/lib/pixel', () => ({ trackLead: vi.fn() }));
vi.mock('@/lib/cart-sync', () => ({ forceCartSync: vi.fn() }));
vi.mock('@/lib/club-popup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/club-popup')>()),
  clubPopupOffer: () => offer.current,
}));

import ClubPopup from './ClubPopup';

// Node's own experimental localStorage global shadows jsdom's, so the test
// brings an in-memory one.
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

const PHONE_PLACEHOLDER = 'נייד לוואטסאפ (לא חובה)';
const EMAIL_PLACEHOLDER = 'כתובת מייל';
const phoneInput = () => screen.getByPlaceholderText(PHONE_PLACEHOLDER) as HTMLInputElement;
const emailInput = () => screen.getByPlaceholderText(EMAIL_PLACEHOLDER) as HTMLInputElement;
const type = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });

async function openPopup(kind: 'coupon' | 'sale') {
  offer.current = kind === 'sale' ? { kind: 'sale' } : { kind: 'coupon', code: 'CLUB10' };
  render(<ClubPopup />);
  await act(async () => {
    vi.advanceTimersByTime(POPUP_DELAY_MS + 1);
  });
}

async function submit() {
  await act(async () => {
    fireEvent.submit(emailInput().closest('form')!);
  });
}

describe('ClubPopup phone field', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', memoryStorage());
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, memberToken: 'tok' }),
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(['coupon', 'sale'] as const)(
    'shows the optional phone and the new consent line in the %s version',
    async (kind) => {
      await openPopup(kind);
      expect(phoneInput().required).toBe(false);
      expect(emailInput().required).toBe(true);
      expect(screen.getByText(POPUP_CONSENT_TEXT)).toBeTruthy();
      expect(screen.getByText(POPUP_PHONE_HINT)).toBeTruthy();
    }
  );

  it('gives the phone the mobile keyboard and autofill hints', async () => {
    await openPopup('coupon');
    expect(phoneInput().type).toBe('tel');
    expect(phoneInput().inputMode).toBe('tel');
    expect(phoneInput().autocomplete).toBe('tel');
    expect(phoneInput().maxLength).toBe(20);
  });

  it('a bad phone shows the error, sends nothing and keeps what was typed', async () => {
    await openPopup('coupon');
    type(emailInput(), 'a@b.test');
    type(phoneInput(), '03-1234567');
    await submit();
    expect(screen.getByRole('alert').textContent).toBe(POPUP_PHONE_ERROR);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(phoneInput().value).toBe('03-1234567');
    expect(emailInput().value).toBe('a@b.test');
  });

  it('typed email and phone read left to right, empty fields read right to left', async () => {
    await openPopup('coupon');
    expect(phoneInput().dir).toBe('rtl');
    expect(emailInput().dir).toBe('rtl');
    type(phoneInput(), '050');
    type(emailInput(), 'a');
    expect(phoneInput().dir).toBe('ltr');
    expect(emailInput().dir).toBe('ltr');
    type(phoneInput(), '');
    expect(phoneInput().dir).toBe('rtl');
  });

  it('sends the typed phone with the sign-up', async () => {
    await openPopup('coupon');
    type(emailInput(), 'a@b.test');
    type(phoneInput(), ' 050-123-4567 ');
    await submit();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toMatchObject({ email: 'a@b.test', phone: '050-123-4567' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('joins with the phone left empty', async () => {
    await openPopup('sale');
    type(emailInput(), 'a@b.test');
    await submit();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.phone).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('still announces an error from the server answer', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ success: false, message: 'יותר מדי ניסיונות, נסו שוב מאוחר יותר' }),
    });
    await openPopup('coupon');
    type(emailInput(), 'a@b.test');
    await submit();
    expect(screen.getByRole('alert').textContent).toBe('יותר מדי ניסיונות, נסו שוב מאוחר יותר');
  });

  it('shows a phone error from the server in the alert line and keeps what was typed', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ success: false, message: POPUP_PHONE_ERROR }),
    });
    await openPopup('coupon');
    type(emailInput(), 'a@b.test');
    type(phoneInput(), '0501234567');
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert').textContent).toBe(POPUP_PHONE_ERROR);
    expect(phoneInput().value).toBe('0501234567');
    expect(emailInput().value).toBe('a@b.test');
  });

  it('gives every field an accessible name', async () => {
    await openPopup('coupon');
    expect(screen.getByLabelText(PHONE_PLACEHOLDER)).toBe(phoneInput());
    expect(screen.getByLabelText(EMAIL_PLACEHOLDER)).toBe(emailInput());
    expect(screen.getByLabelText('שם פרטי (לא חובה)')).toBeTruthy();
  });
});
