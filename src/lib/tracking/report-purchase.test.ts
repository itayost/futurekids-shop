import { describe, expect, it, vi } from 'vitest';
import { claimPurchase, rememberCheckoutStarted } from './purchase';
import { claimPurchaseOnServer, OTHER_BROWSER_DELAY_MS, reportPurchaseOnce } from './report-purchase';

const ORDER_ID = '3f1c2a4e-8b7d-4c6a-9e2f-1a2b3c4d5e6f';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

function setup(serverAnswer: boolean) {
  const storage = memoryStorage();
  const events: string[] = [];
  const deps = {
    storage,
    claimOnServer: vi.fn(async (orderId: string) => {
      events.push(`claim:${orderId}`);
      return serverAnswer;
    }),
    wait: vi.fn(async (ms: number) => void events.push(`wait:${ms}`)),
    push: vi.fn(() => void events.push('push')),
  };
  return { storage, events, deps };
}

describe('reportPurchaseOnce', () => {
  it('reports at once from the browser that started the checkout, once the server agrees', async () => {
    const { storage, events, deps } = setup(true);
    rememberCheckoutStarted(ORDER_ID, storage);

    expect(await reportPurchaseOnce(ORDER_ID, deps)).toBe(true);
    expect(events).toEqual([`claim:${ORDER_ID}`, 'push']);
  });

  it('gives the browser that started the checkout a head start before claiming from another browser', async () => {
    const { events, deps } = setup(true);

    expect(await reportPurchaseOnce(ORDER_ID, deps)).toBe(true);
    expect(events).toEqual([`wait:${OTHER_BROWSER_DELAY_MS}`, `claim:${ORDER_ID}`, 'push']);
  });

  it('does not report when another browser already reported the order', async () => {
    const { storage, deps } = setup(false);
    rememberCheckoutStarted(ORDER_ID, storage);

    expect(await reportPurchaseOnce(ORDER_ID, deps)).toBe(false);
    expect(deps.push).not.toHaveBeenCalled();
  });

  it('does not ask the server again after a refresh in the same browser', async () => {
    const { storage, deps } = setup(true);
    claimPurchase(ORDER_ID, storage);

    expect(await reportPurchaseOnce(ORDER_ID, deps)).toBe(false);
    expect(deps.claimOnServer).not.toHaveBeenCalled();
    expect(deps.push).not.toHaveBeenCalled();
  });
});

describe('claimPurchaseOnServer', () => {
  const respond = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  it('asks the purchase-report route about this order', async () => {
    const fetchImpl = respond(200, { report: true });
    await claimPurchaseOnServer(ORDER_ID, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith('/api/payment/purchase-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: ORDER_ID }),
    });
  });

  it('is true when the server hands this browser the report', async () => {
    expect(await claimPurchaseOnServer(ORDER_ID, respond(200, { report: true }))).toBe(true);
  });

  it('is false when the server says the order was already reported', async () => {
    expect(await claimPurchaseOnServer(ORDER_ID, respond(200, { report: false }))).toBe(false);
  });

  // Losing a purchase costs more than the rare duplicate, so anything short of
  // a clear "no" still reports.
  it('is true when the server fails', async () => {
    expect(await claimPurchaseOnServer(ORDER_ID, respond(503, { error: 'down' }))).toBe(true);
  });

  it('is true when the request does not get through', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await claimPurchaseOnServer(ORDER_ID, fetchImpl)).toBe(true);
  });
});
