import { useCallback, useMemo, useState } from 'react';
import type { AdminOrder, RecentOrders } from '@/lib/admin/orders';
import { fetchOlderOrders } from '@/lib/admin/orders-api';

export type OlderState = 'idle' | 'loading' | 'failed' | 'ready';

interface Kept {
  orders: AdminOrder[];
  // How many older orders there were when these were asked for.
  count: number;
}

// The orders that the recent load leaves out: most of the shop's history, read
// once and kept. Every recent load says how many older ones there are; when
// that number moved, what is kept is out of date and is dropped.
export function useOlderLoad(recent: RecentOrders | null, guarded: <R>(work: Promise<R>) => Promise<R>) {
  const [kept, setKept] = useState<Kept | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('idle');
  const count = recent?.older.all ?? null;

  const older = useMemo(() => {
    if (count === 0) return [];
    return kept?.count === count ? kept.orders : null;
  }, [kept, count]);

  const load = useCallback(async () => {
    if (count === null) return;
    setStatus('loading');
    try {
      setKept({ orders: await guarded(fetchOlderOrders()), count });
      setStatus('idle');
    } catch (error) {
      console.error('Older orders did not load:', error);
      setStatus('failed');
    }
  }, [count, guarded]);

  // The same change that was made to an order the recent load has.
  const change = useCallback((update: (order: AdminOrder) => AdminOrder) => {
    setKept((current) => current && { ...current, orders: current.orders.map(update) });
  }, []);

  const drop = useCallback((id: string) => {
    setKept((current) => {
      const orders = current?.orders.filter((order) => order.id !== id);
      return current && orders && orders.length < current.orders.length ? { orders, count: current.count - 1 } : current;
    });
  }, []);

  const state: OlderState = older ? 'ready' : status;
  return { older, state, load, change, drop };
}
