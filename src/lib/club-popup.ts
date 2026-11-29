// Pure state + eligibility logic for the members-club popup. No window access
// here so it stays unit-testable; ClubPopup.tsx owns the localStorage I/O.

import { isSaleActive } from './sale';

export const CLUB_POPUP_STORAGE_KEY = 'club_popup';
export const CLUB_COUPON_CODE = 'CLUB10';
// How long after the cookie banner is answered the popup opens. Was 6s; the
// client asked for it a little sooner.
export const POPUP_DELAY_MS = 3000;
export const DISMISS_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const EXCLUDED_PATH_PREFIXES = ['/checkout', '/payment', '/success', '/admin'];

export interface ClubPopupState {
  status: 'dismissed' | 'joined';
  ts: number;
  email?: string;
  token?: string;
}

// Safe parse of the stored state; anything malformed becomes null and gets
// overwritten on the next write.
export function parseClubPopupState(raw: string | null): ClubPopupState | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;

    const candidate = parsed as Record<string, unknown>;
    if (candidate.status !== 'dismissed' && candidate.status !== 'joined') return null;
    if (typeof candidate.ts !== 'number' || !Number.isFinite(candidate.ts)) return null;

    const state: ClubPopupState = { status: candidate.status, ts: candidate.ts };
    const withEmail =
      typeof candidate.email === 'string' && candidate.email
        ? { ...state, email: candidate.email }
        : state;
    if (typeof candidate.token === 'string' && candidate.token) {
      return { ...withEmail, token: candidate.token };
    }
    return withEmail;
  } catch {
    return null;
  }
}

export function isExcludedPath(pathname: string): boolean {
  return EXCLUDED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function isPopupEligible(
  state: ClubPopupState | null,
  now: number,
  pathname: string
): boolean {
  if (isExcludedPath(pathname)) return false;
  // It runs through a sale too, offering the sale instead of its coupon (see
  // clubPopupOffer), so signups keep coming while coupons are off.
  if (!state) return true;
  if (state.status === 'joined') return false;
  return now - state.ts >= DISMISS_TTL_MS;
}

// What joining gets you right now. Coupons are off during a sale, so the popup
// and the welcome email offer the sale price, which needs no code, instead of
// the club coupon.
export type ClubOffer = { kind: 'coupon'; code: string } | { kind: 'sale' };

export function clubPopupOffer(now: number): ClubOffer {
  return isSaleActive(now) ? { kind: 'sale' } : { kind: 'coupon', code: CLUB_COUPON_CODE };
}

export function getMemberEmail(state: ClubPopupState | null): string | null {
  if (state?.status !== 'joined') return null;
  return state.email ?? null;
}

// Email + ownership token pair needed for cart syncs; null unless both exist.
export function getMemberIdentity(
  state: ClubPopupState | null
): { email: string; token: string } | null {
  if (state?.status !== 'joined' || !state.email || !state.token) return null;
  return { email: state.email, token: state.token };
}
