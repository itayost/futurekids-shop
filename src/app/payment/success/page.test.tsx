// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider, useCart } from '@/components/CartProvider';
import { CLUB_POPUP_STORAGE_KEY } from '@/lib/club-popup';
import { CART_STORAGE_KEY, SYNCED_CART_STORAGE_KEY } from '@/lib/cart-sync';
import PaymentSuccessPage from './page';

// The buyer is back from iCount with a paid order.
const paymentReturn = new URLSearchParams({ orderId: 'order-1', payment_id: 'pay-1', doc_id: 'doc-1' });
vi.mock('@/components/payment/usePaymentReturn', () => ({ usePaymentReturn: () => paymentReturn }));

const BOUGHT = [{ productId: 'ai-book', quantity: 1 }];

// Every cart snapshot the page sends to the member cart endpoint.
let cartPosts: unknown[];

function CartCount() {
  const { items } = useCart();
  return <output aria-label="cart count">{items.length}</output>;
}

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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  cartPosts = [];
  vi.stubGlobal('localStorage', memoryStorage());
  // A club member whose cart was already synced before checkout.
  localStorage.setItem(
    CLUB_POPUP_STORAGE_KEY,
    JSON.stringify({ status: 'joined', ts: Date.now(), email: 'member@example.com', token: 'member-token' })
  );
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([{ ...BOUGHT[0], name: 'ai-book', price: 75 }]));
  localStorage.setItem(SYNCED_CART_STORAGE_KEY, JSON.stringify(BOUGHT));

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/club/cart') cartPosts.push(JSON.parse(String(init?.body)).items);
      return { ok: true, json: async () => ({ success: true }) };
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('payment success page', () => {
  // The server deletes the member's cart snapshot when the order is paid. If the
  // page re-saves the bought cart afterwards, the reminder cron emails the buyer
  // about it a day later.
  it('never sends the bought cart back as a member cart snapshot', async () => {
    const view = await act(async () =>
      render(
        <CartProvider>
          <PaymentSuccessPage />
          <CartCount />
        </CartProvider>
      )
    );

    // Past the cart sync debounce, then the buyer leaves the page.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(view.getByText('התשלום הושלם!')).toBeTruthy();
    expect(cartPosts).not.toContainEqual(BOUGHT);
    expect(cartPosts.at(-1)).toEqual([]);
    expect(view.getByLabelText('cart count').textContent).toBe('0');
  });
});

describe('payment success page while iCount has not confirmed yet', () => {
  let verifyCalls: number;

  // The verify route answers "pending" this many times, then confirms.
  function verifyAnswers(pendingTimes: number) {
    verifyCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/payment/verify') {
          verifyCalls += 1;
          if (verifyCalls <= pendingTimes) {
            return { ok: true, status: 202, json: async () => ({ success: false, pending: true }) };
          }
        }
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      })
    );
  }

  async function renderPage() {
    const view = await act(async () =>
      render(
        <CartProvider>
          <PaymentSuccessPage />
          <CartCount />
        </CartProvider>
      )
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    return view;
  }

  it('asks again and shows the paid page once the receipt arrives', async () => {
    verifyAnswers(2);

    const view = await renderPage();

    expect(verifyCalls).toBe(3);
    expect(view.getByText('התשלום הושלם!')).toBeTruthy();
    expect(view.getByLabelText('cart count').textContent).toBe('0');
  });

  it('tells the buyer the payment is being checked and keeps the cart when it never confirms', async () => {
    verifyAnswers(Infinity);

    const view = await renderPage();

    expect(verifyCalls).toBe(5);
    expect(view.getByText('התשלום בבדיקה')).toBeTruthy();
    expect(view.queryByText('התשלום הושלם!')).toBeNull();
    expect(view.getByLabelText('cart count').textContent).toBe('1');
  });

  it('keeps trying through a dropped connection and shows the paid page', async () => {
    verifyCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/payment/verify' && ++verifyCalls === 1) throw new TypeError('Failed to fetch');
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      })
    );

    const view = await renderPage();

    expect(verifyCalls).toBe(2);
    expect(view.getByText('התשלום הושלם!')).toBeTruthy();
  });

  it('treats a server error page as not confirmed yet, never as a failed payment', async () => {
    verifyCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/payment/verify') {
          verifyCalls += 1;
          return {
            ok: false,
            status: 504,
            json: async () => {
              throw new SyntaxError('Unexpected token <');
            },
          };
        }
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      })
    );

    const view = await renderPage();

    expect(verifyCalls).toBe(5);
    expect(view.getByText('התשלום בבדיקה')).toBeTruthy();
    expect(view.getByRole('button', { name: 'לבדוק שוב' })).toBeTruthy();
  });

  it('says the order number is missing, without asking the server, when iCount sent none back', async () => {
    verifyAnswers(0);
    paymentReturn.delete('orderId');

    try {
      const view = await renderPage();

      expect(view.getByText('מספר הזמנה חסר')).toBeTruthy();
      expect(verifyCalls).toBe(0);
    } finally {
      paymentReturn.set('orderId', 'order-1');
    }
  });

  it('checks again when the buyer asks to', async () => {
    verifyAnswers(5);
    const view = await renderPage();

    await act(async () => {
      view.getByRole('button', { name: 'לבדוק שוב' }).click();
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(verifyCalls).toBe(6);
    expect(view.getByText('התשלום הושלם!')).toBeTruthy();
  });
});
