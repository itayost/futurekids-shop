'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { shippingQueue, type AdminOrder, type OrderFilter, type OrderStatus, type ShippingQueue } from '@/lib/admin/orders';
import {
  deleteOrder,
  downloadChitaFile,
  fetchOrders,
  patchOrders,
  SignedOutError,
  type FileRequest,
} from '@/lib/admin/orders-api';

// What the list shows. Kept here and not in the address, so that coming back
// from an order finds it again and no customer's name lands in a URL.
export interface ListView {
  query: string;
  // null until the owner picks one.
  filter: OrderFilter | null;
}

export interface Notice {
  text: string;
  // Orders to put back among those waiting to be sent.
  undoIds?: string[];
}

interface OrdersContextValue {
  // null until the first load ends.
  orders: AdminOrder[] | null;
  queue: ShippingQueue | null;
  // The moment "today" and "yesterday" are counted from.
  now: Date;
  loadFailed: boolean;
  reload: () => Promise<void>;
  // Answers the ids that changed; throws when the change did not go through.
  changeStatus: (ids: string[], status: OrderStatus, from?: OrderStatus) => Promise<string[]>;
  removeOrder: (id: string) => Promise<void>;
  // Answers false when no order was left for the file.
  downloadFile: (asked: FileRequest) => Promise<boolean>;
  view: ListView;
  setView: (view: ListView) => void;
  notice: Notice | null;
  setNotice: (notice: Notice | null) => void;
}

const OrdersContext = createContext<OrdersContextValue | null>(null);

export function useOrders(): OrdersContextValue {
  const value = useContext(OrdersContext);
  if (!value) throw new Error('useOrders needs an OrdersProvider');
  return value;
}

// A tab left open on a phone shows yesterday's orders, so coming back to it
// loads them again.
const STALE_AFTER_MS = 60 * 1000;

export function OrdersProvider({ onSignedOut, children }: { onSignedOut: () => void; children: React.ReactNode }) {
  const [orders, setOrders] = useState<AdminOrder[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [view, setView] = useState<ListView>({ query: '', filter: null });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [now, setNow] = useState(() => new Date());
  const loadedAt = useRef(0);
  const signedOut = useRef(onSignedOut);
  useEffect(() => {
    signedOut.current = onSignedOut;
  });

  const guarded = useCallback(async <T,>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch (error) {
      if (error instanceof SignedOutError) signedOut.current();
      throw error;
    }
  }, []);

  const reload = useCallback(async () => {
    try {
      const loaded = await guarded(fetchOrders());
      loadedAt.current = Date.now();
      setOrders(loaded);
      setNow(new Date());
      setLoadFailed(false);
    } catch (error) {
      console.error('Orders did not load:', error);
      setLoadFailed(true);
    }
  }, [guarded]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first load; state is set only after the answer
    void reload();
    const refresh = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > STALE_AFTER_MS) void reload();
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [reload]);

  const changeStatus = useCallback(
    async (ids: string[], status: OrderStatus, from?: OrderStatus) => {
      const changed = new Map((await guarded(patchOrders(ids, status, from))).map((order) => [order.id, order]));
      setOrders((current) => current && current.map((order) => ({ ...order, ...changed.get(order.id) })));
      // Someone else moved an order first: show where things really stand.
      if (changed.size < ids.length) await reload();
      return [...changed.keys()];
    },
    [guarded, reload]
  );

  const removeOrder = useCallback(
    async (id: string) => {
      await guarded(deleteOrder(id));
      setOrders((current) => current && current.filter((order) => order.id !== id));
    },
    [guarded]
  );

  const downloadFile = useCallback(
    async (asked: FileRequest) => {
      const saved = await guarded(downloadChitaFile(asked));
      await reload();
      return saved;
    },
    [guarded, reload]
  );

  const queue = useMemo(() => orders && shippingQueue(orders), [orders]);
  const value = useMemo(
    () => ({ orders, queue, now, loadFailed, reload, changeStatus, removeOrder, downloadFile, view, setView, notice, setNotice }),
    [orders, queue, now, loadFailed, reload, changeStatus, removeOrder, downloadFile, view, notice]
  );

  return <OrdersContext value={value}>{children}</OrdersContext>;
}
