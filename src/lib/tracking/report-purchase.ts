import { checkoutStartedHere, claimPurchase } from './purchase';

// A payment app (Bit, a wallet) can bring the buyer back to the success page in
// a second browser while the first one gets there too, and each would report
// the purchase. The server hands the report to one browser per order. The
// browser where the checkout started waits for nothing; any other waits this
// long first, so the visit that came from the ad keeps the purchase.
export const OTHER_BROWSER_DELAY_MS = 5000;

export interface ReportPurchaseDeps {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  claimOnServer: (orderId: string) => Promise<boolean>;
  wait: (ms: number) => Promise<unknown>;
  push: () => void;
}

// Pushes the GA4 purchase if this browser is the one to report the order.
// Resolves to whether it did.
export async function reportPurchaseOnce(orderId: string, deps: ReportPurchaseDeps): Promise<boolean> {
  // Already reported from this browser (a refresh, a return visit).
  if (!claimPurchase(orderId, deps.storage)) return false;

  if (!checkoutStartedHere(orderId, deps.storage)) await deps.wait(OTHER_BROWSER_DELAY_MS);
  if (!(await deps.claimOnServer(orderId))) return false;

  deps.push();
  return true;
}

// Asks the server whether this browser reports the order. Only a clear "no"
// stops it: losing a purchase costs more than the rare duplicate when the
// server cannot answer.
export async function claimPurchaseOnServer(orderId: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetchImpl('/api/payment/purchase-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId }),
    });
    if (!response.ok) return true;
    const result: unknown = await response.json().catch(() => null);
    return !(typeof result === 'object' && result !== null && (result as { report?: unknown }).report === false);
  } catch {
    return true;
  }
}
