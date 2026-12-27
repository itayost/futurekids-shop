'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  countOrders,
  shippingQueue,
  withOlder,
  type AdminOrder,
  type OrderFilter,
  type OrderStatus,
  type ShippingQueue,
} from '@/lib/admin/orders';
import {
  deleteOrder,
  downloadChitaFile,
  fetchRecentOrders,
  patchOrders,
  type FileRequest,
} from '@/lib/admin/orders-api';
import { useLoaded } from '../useLoaded';
import { useOlderLoad, type OlderState } from './useOlderLoad';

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
  // null until the first load ends. Holds the older orders only once a screen
  // asked for them with useOlderOrders.
  orders: AdminOrder[] | null;
  // Of all the orders, the older ones included, loaded or not.
  counts: Record<OrderFilter, number> | null;
  older: OlderState;
  loadOlder: () => Promise<void>;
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

// For a screen that has to look at all the orders. Loads the older ones while
// `isNeeded`, and says how that stands.
export function useOlderOrders(isNeeded: boolean): OlderState {
  const { orders, older, loadOlder } = useOrders();
  const isMissing = isNeeded && orders !== null && older === 'idle';
  useEffect(() => {
    if (isMissing) void loadOlder();
  }, [isMissing, loadOlder]);
  // Until the effect runs it is about to load.
  return isMissing ? 'loading' : older;
}

export function OrdersProvider({ children }: { children: React.ReactNode }) {
  const { data: recent, now, loadFailed, reload, guarded, show } = useLoaded(fetchRecentOrders);
  const { older: olderOrders, state: older, load: loadOlder, change: changeOlder, drop: dropOlder } = useOlderLoad(recent, guarded);
  const [view, setView] = useState<ListView>({ query: '', filter: null });
  const [notice, setNotice] = useState<Notice | null>(null);

  const changeStatus = useCallback(
    async (ids: string[], status: OrderStatus, from?: OrderStatus) => {
      const changed = new Map((await guarded(patchOrders(ids, status, from))).map((order) => [order.id, order]));
      const update = (order: AdminOrder) => ({ ...order, ...changed.get(order.id) });
      changeOlder(update);
      const loaded = show((current) => ({ ...current, orders: current.orders.map(update) }));
      // Someone else moved an order first: wait, to show where things really stand.
      if (changed.size < ids.length) await loaded;
      return [...changed.keys()];
    },
    [guarded, show, changeOlder]
  );

  const removeOrder = useCallback(
    async (id: string) => {
      await guarded(deleteOrder(id));
      dropOlder(id);
      void show(({ orders, older }) => {
        const rest = orders.filter((order) => order.id !== id);
        return rest.length < orders.length ? { orders: rest, older } : { orders, older: { ...older, all: older.all - 1 } };
      });
    },
    [guarded, show, dropOlder]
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

  const orders = useMemo(() => recent && withOlder(recent.orders, olderOrders ?? []), [recent, olderOrders]);
  const counts = useMemo(() => {
    if (!recent || !orders) return null;
    const loaded = countOrders(orders);
    if (olderOrders) return loaded;
    return { ...loaded, sent: loaded.sent + recent.older.sent, all: loaded.all + recent.older.all };
  }, [recent, orders, olderOrders]);
  const queue = useMemo(() => orders && shippingQueue(orders), [orders]);
  const value = useMemo(
    () => ({ orders, counts, older, loadOlder, queue, now, loadFailed, reload, changeStatus, removeOrder, downloadFile, view, setView, notice, setNotice }),
    [orders, counts, older, loadOlder, queue, now, loadFailed, reload, changeStatus, removeOrder, downloadFile, view, notice]
  );

  return <OrdersContext value={value}>{children}</OrdersContext>;
}
