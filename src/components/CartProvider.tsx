'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { CartItem, CartContextType, Product, Toast } from '@/types';
import ToastContainer from './Toast';
import { trackAddToCart } from '@/lib/pixel';
import { CART_STORAGE_KEY, scheduleCartSync } from '@/lib/cart-sync';
import { priceCart } from '@/lib/cart-pricing';
import { priceOf } from '@/lib/sale';
import { cartEcommerce, lineFor } from '@/lib/tracking/ga4';
import { pushEcommerce } from '@/lib/tracking/data-layer';
import { usePriceMoment } from './sale/usePriceMoment';

const CartContext = createContext<CartContextType | undefined>(undefined);

// add_to_cart / remove_from_cart with only the units this action changed.
function trackCartChange(event: 'add_to_cart' | 'remove_from_cart', item: CartItem, quantity: number) {
  const line = lineFor(item.productId, quantity, Date.now(), item);
  pushEcommerce(event, cartEcommerce([line]));
}

// A bundle goes in as one action; its bundle discount is part of what it costs.
function trackBundleAdd(products: Product[]) {
  const now = Date.now();
  const counts = products.reduce<Map<string, number>>(
    (acc, product) => new Map(acc).set(product.id, (acc.get(product.id) ?? 0) + 1),
    new Map()
  );
  const lines = [...counts].map(([id, quantity]) => lineFor(id, quantity, now));
  const { bundleDiscount } = priceCart(lines, now);
  pushEcommerce('add_to_cart', cartEcommerce(lines, { discount: bundleDiscount }));
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  // Load cart from localStorage on mount
  useEffect(() => {
    const stored = localStorage.getItem(CART_STORAGE_KEY);
    if (stored) {
      try {
        setItems(JSON.parse(stored));
      } catch {
        localStorage.removeItem(CART_STORAGE_KEY);
      }
    }
    setIsLoaded(true);
  }, []);

  // Save cart to localStorage when items change; also sync a snapshot to the
  // server for identified club members (silent no-op for guests).
  useEffect(() => {
    if (isLoaded) {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
      scheduleCartSync(items);
    }
  }, [items, isLoaded]);

  const addToast = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((current) => [...current, { ...toast, id }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const addItem = (product: Product) => {
    setItems((current) => {
      const existing = current.find((item) => item.productId === product.id);
      if (existing) {
        return current.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [
        ...current,
        {
          productId: product.id,
          slug: product.slug,
          name: product.name,
          price: product.price,
          quantity: 1,
          image: product.image,
        },
      ];
    });
    trackAddToCart({
      content_name: product.name,
      content_ids: [product.id],
      value: priceOf(product, Date.now()),
    });
    pushEcommerce('add_to_cart', cartEcommerce([lineFor(product.id, 1, Date.now())]));
    // Show toast instead of opening cart
    addToast({
      type: 'success',
      message: 'נוסף לסל!',
      productName: product.name,
    });
  };

  // Add several products at once (e.g. a full bundle) with a single toast
  const addItems = (productsToAdd: Product[]) => {
    if (productsToAdd.length === 0) return;

    setItems((current) =>
      productsToAdd.reduce<CartItem[]>((acc, product) => {
        const existing = acc.find((item) => item.productId === product.id);
        if (existing) {
          return acc.map((item) =>
            item.productId === product.id
              ? { ...item, quantity: item.quantity + 1 }
              : item
          );
        }
        return [
          ...acc,
          {
            productId: product.id,
            slug: product.slug,
            name: product.name,
            price: product.price,
            quantity: 1,
            image: product.image,
          },
        ];
      }, current)
    );

    // Fire one pixel event per unique product
    const tracked = new Set<string>();
    productsToAdd.forEach((product) => {
      if (tracked.has(product.id)) return;
      tracked.add(product.id);
      trackAddToCart({
        content_name: product.name,
        content_ids: [product.id],
        value: priceOf(product, Date.now()),
      });
    });
    trackBundleAdd(productsToAdd);

    addToast({
      type: 'success',
      message: 'המארז נוסף לסל!',
    });
  };

  const removeItem = (productId: string) => {
    const removedItem = items.find((item) => item.productId === productId);
    if (!removedItem) return;

    setItems((current) => current.filter((item) => item.productId !== productId));
    trackCartChange('remove_from_cart', removedItem, removedItem.quantity);

    // Show undo toast
    addToast({
      type: 'undo',
      message: 'הפריט הוסר מהסל',
      productName: removedItem.name,
      undoAction: () => {
        setItems((current) => [...current, removedItem]);
        trackCartChange('add_to_cart', removedItem, removedItem.quantity);
      },
    });
  };

  const updateQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeItem(productId);
      return;
    }
    const existing = items.find((item) => item.productId === productId);
    if (existing && quantity !== existing.quantity) {
      const change = quantity - existing.quantity;
      trackCartChange(change > 0 ? 'add_to_cart' : 'remove_from_cart', existing, Math.abs(change));
    }
    setItems((current) =>
      current.map((item) =>
        item.productId === productId ? { ...item, quantity } : item
      )
    );
  };

  // Stable, so the payment success page can depend on it in an effect.
  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  // Swaps the whole cart (a reminder link restoring it). No tracking, no toast.
  // Stable, so RestoreCart can depend on it in an effect.
  const replaceCart = useCallback((next: CartItem[]) => {
    setItems([...next]);
  }, []);

  // Prices come from the catalog on every render, never from what was stored
  // with the item, and through the same function the checkout server uses.
  const moment = usePriceMoment();
  const { lines, subtotal, bundleDiscount, bundleName, total, saleSavings } = priceCart(items, moment);

  const hasBundle = bundleDiscount > 0;
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        items: lines,
        addItem,
        addItems,
        removeItem,
        updateQuantity,
        clearCart,
        replaceCart,
        isLoaded,
        subtotal,
        bundleDiscount,
        bundleName,
        hasBundle,
        total,
        saleSavings,
        itemCount,
        isOpen,
        setIsOpen,
        toasts,
        dismissToast,
      }}
    >
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
