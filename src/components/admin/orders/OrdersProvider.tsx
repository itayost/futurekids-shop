'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { shippingQueue, type AdminOrder, type OrderFilter, type OrderStatus, type ShippingQueue } from '@/lib/admin/orders';
import {
  deleteOrder,
  downloadChitaFile,
  fetchOrders,
  patchOrders,
  type FileRequest,
} from '@/lib/admin/orders-api';
import { useLoaded } from '../useLoaded';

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

export function OrdersProvider({ children }: { children: React.ReactNode }) {
  const { data: orders, now, loadFailed, reload, guarded, show } = useLoaded(fetchOrders);
  const [view, setView] = useState<ListView>({ query: '', filter: null });
  const [notice, setNotice] = useState<Notice | null>(null);

  const changeStatus = useCallback(
    async (ids: string[], status: OrderStatus, from?: OrderStatus) => {
      const changed = new Map((await guarded(patchOrders(ids, status, from))).map((order) => [order.id, order]));
      const loaded = show((current) => current.map((order) => ({ ...order, ...changed.get(order.id) })));
      // Someone else moved an order first: wait, to show where things really stand.
      if (changed.size < ids.length) await loaded;
      return [...changed.keys()];
    },
    [guarded, show]
  );

  const removeOrder = useCallback(
    async (id: string) => {
      await guarded(deleteOrder(id));
      void show((current) => current.filter((order) => order.id !== id));
    },
    [guarded, show]
  );

  const downloadFile = useCallback(
    async (asked: FileRequest) => {
      try {
        return await guarded(downloadChitaFile(asked));
      } finally {
        // Also when the download broke: the file may be recorded already.
        await reload();
      }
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
