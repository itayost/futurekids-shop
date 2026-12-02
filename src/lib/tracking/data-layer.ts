import { trackingAllowed, userDataAllowed } from '@/lib/consent';
import type { UserData } from './user-data';

// The one place the site writes to window.dataLayer for GTM. Nothing is
// pushed after the visitor declined tracking, matching the Meta Pixel.

declare global {
  interface Window {
    dataLayer?: unknown[];
  }
}

type ConsentType = 'analytics_storage' | 'ad_storage' | 'ad_user_data' | 'ad_personalization';

// How long a redirect waits for GTM to finish its tags before leaving anyway
// (GTM blocked, not loaded, or slow).
const CALLBACK_TIMEOUT_MS = 1500;

let consentDefaultSent = false;

function dataLayer(): unknown[] {
  window.dataLayer = window.dataLayer || [];
  return window.dataLayer;
}

// Google tags read consent commands only as a real `arguments` object, never
// as an array, so the parameters exist for the type checker alone.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function gtag(..._args: unknown[]): void {
  // eslint-disable-next-line prefer-rest-params
  dataLayer().push(arguments);
}

function consentState(): Record<ConsentType, 'granted' | 'denied'> {
  const state = trackingAllowed() ? 'granted' : 'denied';
  return {
    analytics_storage: state,
    ad_storage: state,
    ad_user_data: state,
    ad_personalization: state,
  };
}

// Consent Mode v2 default, sent before GTM loads and before any event.
export function initConsent(): void {
  if (typeof window === 'undefined' || consentDefaultSent) return;
  consentDefaultSent = true;
  gtag('consent', 'default', consentState());
}

// GA4's documented opt-out flag. Consent "denied" alone still lets a loaded
// GA4 tag send cookieless pings; this stops it from sending at all.
function optOutOfGa4(): void {
  const id = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  if (id) (window as unknown as Record<string, unknown>)[`ga-disable-${id}`] = true;
}

// Called when the visitor answers the cookie banner.
export function updateConsent(): void {
  if (typeof window === 'undefined') return;
  initConsent();
  gtag('consent', 'update', consentState());
  if (!trackingAllowed()) optOutOfGa4();
}

function callbackOnce(done: () => void) {
  let called = false;
  const finish = () => {
    if (called) return;
    called = true;
    done();
  };
  setTimeout(finish, CALLBACK_TIMEOUT_MS);
  return { eventCallback: finish, eventTimeout: CALLBACK_TIMEOUT_MS };
}

export function pushEvent(event: string, params: Record<string, unknown>): void {
  if (typeof window === 'undefined' || !trackingAllowed()) return;
  initConsent();
  dataLayer().push({ event, ...params });
}

// A commerce event, with the previous ecommerce object cleared first as GTM
// requires. `onDone` runs once GTM has fired its tags, or after a timeout; use
// it to leave the page without cutting the event off. `userData` goes out only
// for a buyer who accepted, and is cleared after the tags fired, since GTM would
// otherwise keep it for every later event on the page.
export function pushEcommerce(
  event: string,
  ecommerce: object,
  { onDone, userData }: { onDone?: () => void; userData?: UserData | null } = {}
): void {
  if (typeof window === 'undefined') return;
  if (!trackingAllowed()) {
    onDone?.();
    return;
  }
  initConsent();
  const layer = dataLayer();
  layer.push({ ecommerce: null });

  if (!userData || !userDataAllowed()) {
    layer.push({ event, ecommerce, ...(onDone ? callbackOnce(onDone) : {}) });
    return;
  }

  const clearUserData = () => {
    layer.push({ user_data: null });
    onDone?.();
  };
  layer.push({ event, ecommerce, user_data: userData, ...callbackOnce(clearUserData) });
}
