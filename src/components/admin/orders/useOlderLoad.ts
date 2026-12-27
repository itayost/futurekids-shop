import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AdminOrder, RecentOrders } from '@/lib/admin/orders';
import { fetchOlderOrders } from '@/lib/admin/orders-api';

export type OlderState = 'idle' | 'loading' | 'failed' | 'ready';

interface Kept {
  orders: AdminOrder[];
  // What the server called the older orders when these were asked for.
  version: string;
}

// The orders that the recent load leaves out: most of the shop's history, read
// once and kept. Every recent load brings their version; when it moved, they
// are read again, and what is kept stays on the screen until then.
export function useOlderLoad(recent: RecentOrders | null, guarded: <R>(work: Promise<R>) => Promise<R>) {
  const [kept, setKept] = useState<Kept | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('idle');
  // Only the answer to the last load counts.
  const latest = useRef(0);
  const version = recent?.older.version ?? null;
  const isNone = recent?.older.all === 0;

  const older = useMemo(() => (isNone ? [] : (kept?.orders ?? null)), [kept, isNone]);

  const read = useCallback((): Promise<void> => {
    if (version === null) return Promise.resolve();
    latest.current += 1;
    const mine = latest.current;
    return guarded(fetchOlderOrders()).then(
      (orders) => {
        if (mine !== latest.current) return;
        setKept({ orders, version });
        setStatus('idle');
      },
      (error) => {
        if (mine !== latest.current) return;
        console.error('Older orders did not load:', error);
        // Known to be out of date, so the screen says they are missing instead.
        setKept(null);
        setStatus('failed');
      }
    );
  }, [version, guarded]);

  const load = useCallback(() => {
    if (version !== null) setStatus('loading');
    return read();
  }, [version, read]);

  const isOutOfDate = kept !== null && version !== null && kept.version !== version;
  useEffect(() => {
    if (isOutOfDate) void read();
  }, [isOutOfDate, read]);

  // The same change that was made to an order the recent load has.
  const change = useCallback((update: (order: AdminOrder) => AdminOrder) => {
    setKept((current) => current && { ...current, orders: current.orders.map(update) });
  }, []);

  const drop = useCallback((id: string) => {
    setKept((current) => current && { ...current, orders: current.orders.filter((order) => order.id !== id) });
  }, []);

  const state: OlderState = older ? 'ready' : status;
  return { older, state, load, change, drop };
}
