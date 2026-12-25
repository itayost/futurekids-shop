// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLUB_POPUP_STORAGE_KEY, POPUP_DELAY_MS, type ClubOffer } from '@/lib/club-popup';
import { SALE } from '@/lib/sale';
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

const phoneInput = () => screen.getByLabelText<HTMLInputElement>('גם בוואטסאפ? (לא חובה)');
const emailInput = () => screen.getByLabelText<HTMLInputElement>('המייל שלך');
const phoneNote = () => document.getElementById(phoneInput().getAttribute('aria-describedby') ?? '')?.textContent;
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

describe('ClubPopup', () => {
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
    'shows the optional phone and the consent line in the %s version',
    async (kind) => {
      await openPopup(kind);
      expect(phoneInput().required).toBe(false);
      expect(emailInput().required).toBe(true);
      expect(screen.getByText(POPUP_CONSENT_TEXT)).toBeTruthy();
      expect(phoneNote()).toBe(POPUP_PHONE_HINT);
      expect(screen.getByLabelText('שם פרטי (לא חובה)')).toBeTruthy();
    }
  );

  it('says what joining gives now', async () => {
    await openPopup('coupon');
    expect(screen.getByRole('dialog', { name: '10% הנחה על ההזמנה הראשונה' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'לקבל 10% הנחה' })).toBeTruthy();
    cleanup();
    await openPopup('sale');
    expect(screen.getByRole('dialog', { name: `מבצע ${SALE.name} באתר KidCode!` })).toBeTruthy();
    expect(screen.getByRole('button', { name: `לקבל עד ${SALE.percent}% הנחה` })).toBeTruthy();
  });

  it('gives the phone the mobile keyboard and autofill hints', async () => {
    await openPopup('coupon');
    expect(phoneInput().type).toBe('tel');
    expect(phoneInput().inputMode).toBe('tel');
    expect(phoneInput().autocomplete).toBe('tel');
    expect(phoneInput().maxLength).toBe(20);
  });

  it('a bad phone says so at the number, sends nothing and keeps what was typed', async () => {
    await openPopup('coupon');
    type(emailInput(), 'a@b.test');
    type(phoneInput(), '03-1234567');
    await submit();
    expect(phoneNote()).toBe(POPUP_PHONE_ERROR);
    expect(phoneInput().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(phoneInput());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(phoneInput().value).toBe('03-1234567');
    expect(emailInput().value).toBe('a@b.test');
    type(phoneInput(), '');
    expect(phoneNote()).toBe(POPUP_PHONE_HINT);
  });

  it('sends the typed phone with the sign-up', async () => {
    await openPopup('coupon');
    type(emailInput(), 'a@b.test');
    type(phoneInput(), ' 050-123-4567 ');
    await submit();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toMatchObject({ email: 'a@b.test', phone: '050-123-4567' });
    expect(screen.queryByRole('alert')?.textContent ?? '').toBe('');
  });

  it('joins with the phone left empty', async () => {
    await openPopup('sale');
    type(emailInput(), 'a@b.test');
    await submit();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.phone).toBe('');
    expect(screen.queryByRole('alert')?.textContent ?? '').toBe('');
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

  it('shows a phone error from the server at the number and keeps what was typed', async () => {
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
    expect(phoneNote()).toBe(POPUP_PHONE_ERROR);
    expect(phoneInput().value).toBe('0501234567');
    expect(emailInput().value).toBe('a@b.test');
  });

  describe('from a link to #club', () => {
    const stored = () => JSON.parse(localStorage.getItem(CLUB_POPUP_STORAGE_KEY) ?? 'null');
    const follow = async () => {
      window.location.hash = '#club';
      await act(async () => {
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
    };
    afterEach(() => window.history.replaceState(null, '', '/'));

    it('opens at once, also for someone who closed it before', async () => {
      localStorage.setItem(CLUB_POPUP_STORAGE_KEY, JSON.stringify({ status: 'dismissed', ts: Date.now() }));
      window.history.replaceState(null, '', '/#club');
      await act(async () => {
        render(<ClubPopup />);
      });
      expect(screen.getByRole('dialog')).toBeTruthy();
      // Closed means closed: the address no longer asks for it.
      fireEvent.click(screen.getByRole('button', { name: 'לא תודה' }));
      expect(window.location.hash).toBe('');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('opens when the link is on the same page', async () => {
      localStorage.setItem(CLUB_POPUP_STORAGE_KEY, JSON.stringify({ status: 'dismissed', ts: Date.now() }));
      render(<ClubPopup />);
      expect(screen.queryByRole('dialog')).toBeNull();
      await follow();
      expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('does not forget a member who opens and closes it', async () => {
      const member = { status: 'joined', ts: Date.now(), email: 'a@b.test', token: 'tok' };
      localStorage.setItem(CLUB_POPUP_STORAGE_KEY, JSON.stringify(member));
      render(<ClubPopup />);
      await follow();
      fireEvent.click(screen.getByRole('button', { name: 'סגירה' }));
      expect(stored()).toEqual(member);
    });
  });
});
