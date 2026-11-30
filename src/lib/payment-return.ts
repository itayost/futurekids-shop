// iCount sends the buyer back to /payment/success (or /failed) with customer
// and card details appended to the URL. Every tag on the page reads the URL, so
// src/proxy.ts keeps only what the payment pages need in this short-lived
// cookie and redirects to the clean URL before the page loads.

export const PAYMENT_RETURN_COOKIE = 'payment_return';
export const PAYMENT_RETURN_MAX_AGE_S = 30 * 60;

// orderId is ours (set in the success/failure URL at checkout); payment_id and
// doc_id are iCount's references for the verify route; error is shown on the
// failed page.
const KEPT_PARAMS = ['orderId', 'payment_id', 'doc_id', 'error'] as const;
const MAX_VALUE_LENGTH = 300;

export function keptReturnParams(params: URLSearchParams): URLSearchParams {
  const kept = new URLSearchParams();
  for (const key of KEPT_PARAMS) {
    const value = params.get(key);
    if (value) kept.set(key, value.slice(0, MAX_VALUE_LENGTH));
  }
  return kept;
}

// The kept values, from a `document.cookie` string. Filtered again, so a cookie
// that was edited by hand still yields nothing else.
export function readPaymentReturnCookie(cookieHeader: string): URLSearchParams {
  const prefix = `${PAYMENT_RETURN_COOKIE}=`;
  const entry = cookieHeader.split(/;\s*/).find((part) => part.startsWith(prefix));
  if (!entry) return new URLSearchParams();
  try {
    return keptReturnParams(new URLSearchParams(decodeURIComponent(entry.slice(prefix.length))));
  } catch {
    return new URLSearchParams();
  }
}
