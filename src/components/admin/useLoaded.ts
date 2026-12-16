import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { SignedOutError } from '@/lib/admin/api';

// What to do when the API says the session is over. The frame sets it.
export const SignedOutContext = createContext<() => void>(() => {});

// A tab left open on a phone shows yesterday's data, so coming back to it
// loads again.
const STALE_AFTER_MS = 60 * 1000;

// One shared copy of what an area shows, kept up to date. `load` must be the
// same function on every render.
export function useLoaded<T>(load: () => Promise<T>) {
  const signedOut = useContext(SignedOutContext);
  // null until the first load ends.
  const [data, setData] = useState<T | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // The moment "today" and "yesterday" are counted from.
  const [now, setNow] = useState(() => new Date());
  const loadedAt = useRef(0);
  // Counts loads and changes. A load whose number is no longer the last one
  // was read before something changed, so its answer is dropped.
  const latest = useRef(0);
  const underWay = useRef(0);

  const guarded = useCallback(
    async <R,>(work: Promise<R>): Promise<R> => {
      try {
        return await work;
      } catch (error) {
        if (error instanceof SignedOutError) signedOut();
        throw error;
      }
    },
    [signedOut]
  );

  const reload = useCallback((): Promise<void> => {
    latest.current += 1;
    const mine = latest.current;
    underWay.current += 1;
    const work = guarded(load()).finally(() => {
      underWay.current -= 1;
    });
    return work.then(
      (loaded) => {
        if (mine !== latest.current) return;
        loadedAt.current = Date.now();
        setData(loaded);
        setNow(new Date());
        setLoadFailed(false);
      },
      (error) => {
        if (mine !== latest.current) return;
        console.error('Admin data did not load:', error);
        setLoadFailed(true);
      }
    );
  }, [guarded, load]);

  // For a timer: on a slow line the loads would pile up, each one dropping the
  // answer of the one before it.
  const refresh = useCallback(() => {
    if (underWay.current === 0) void reload();
  }, [reload]);

  useEffect(() => {
    void reload();
    const comeBack = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > STALE_AFTER_MS) void reload();
    };
    document.addEventListener('visibilitychange', comeBack);
    return () => document.removeEventListener('visibilitychange', comeBack);
  }, [reload]);

  // Shows a saved change at once, then loads again: something may have come
  // in, or been changed elsewhere, since the last load.
  const show = useCallback(
    (update: (data: T) => T) => {
      setData((current) => current && update(current));
      return reload();
    },
    [reload]
  );

  return { data, now, loadFailed, reload, refresh, guarded, show };
}
