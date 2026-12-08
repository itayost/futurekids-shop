// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider } from '@/components/CartProvider';
import { CART_STORAGE_KEY } from '@/lib/cart-sync';
import type { CartItem } from '@/types';
import RestoreCart from './RestoreCart';

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: nav.replace }) }));

const STORED: CartItem[] = [
  { productId: 'encryption-book', slug: 'encryption', name: 'old', price: 75, quantity: 1, image: '/x.png' },
];
const RESTORED: CartItem[] = [
  { productId: 'ai-book', slug: 'ai', name: 'ai', price: 75, quantity: 2, image: '/AI.png' },
];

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

const storedIds = () =>
  (JSON.parse(localStorage.getItem(CART_STORAGE_KEY) ?? '[]') as CartItem[]).map((i) => [i.productId, i.quantity]);

const ui = (items: CartItem[]) => (
  <CartProvider>
    <RestoreCart items={items} />
  </CartProvider>
);

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(STORED));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ success: true }) }))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.replace.mockReset();
});

describe('RestoreCart', () => {
  it('replaces the stored cart with the restored items and goes to checkout', async () => {
    await act(async () => {
      render(ui(RESTORED));
    });
    expect(storedIds()).toEqual([['ai-book', 2]]);
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith('/checkout');
  });

  it('keeps the stored cart when there is nothing to restore, and still goes to checkout', async () => {
    await act(async () => {
      render(ui([]));
    });
    expect(storedIds()).toEqual([['encryption-book', 1]]);
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith('/checkout');
  });

  it('acts once even when re-rendered with the same props', async () => {
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(ui(RESTORED));
    });
    await act(async () => {
      view.rerender(ui(RESTORED));
    });
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(storedIds()).toEqual([['ai-book', 2]]);
  });
});
