const STORAGE_KEY = 'cookie_consent';

export type ConsentValue = 'accepted' | 'declined';

export function getConsent(): ConsentValue | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(STORAGE_KEY) as ConsentValue | null;
}

export function setConsent(value: ConsentValue): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, value);
  window.dispatchEvent(new Event('consent-changed'));
}

// Opt-out model: tracking runs unless the visitor explicitly declined.
export function trackingAllowed(): boolean {
  return getConsent() !== 'declined';
}

// The stricter rule for the buyer's own details: only after a clear yes.
export function userDataAllowed(): boolean {
  return getConsent() === 'accepted';
}
