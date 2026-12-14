'use client';

import { useCallback, useEffect, useState } from 'react';
import { LOGIN_HINT } from '@/components/admin/whatsapp/useCampaignList';

const UNAUTHORIZED = 401;

/**
 * What one admin address answers, loaded when the page opens and again on
 * `reload`. A failed reload keeps the last data and gives the error beside it.
 * Only the newest load counts, so a slow old answer never replaces a new one.
 */
export function useAdminData<T>(url: string, loadError: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let newest = true;
    const load = async () => {
      try {
        const res = await fetch(url);
        const body = res.ok ? ((await res.json()) as T) : null;
        if (!newest) return;
        if (body !== null) setData(body);
        setError(res.ok ? null : res.status === UNAUTHORIZED ? LOGIN_HINT : loadError);
      } catch {
        if (newest) setError(loadError);
      }
    };
    load();
    return () => {
      newest = false;
    };
  }, [url, loadError, attempt]);

  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  return { data, error, reload };
}
