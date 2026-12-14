'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CAMPAIGN_ERROR } from '@/lib/wa-marketing/campaign-api';
import type { CampaignsPayload } from '@/lib/wa-marketing/types';

const LIST_URL = '/api/admin/whatsapp/campaigns';
const REFRESH_MS = 15_000;
export const LOAD_ERROR = 'שגיאה בטעינת הקמפיינים';
export const LOGIN_HINT = 'יש להתחבר דרך עמוד האדמין';

/** What a first load that failed says, by the status of the answer. */
const FIRST_LOAD_ERROR: Readonly<Record<number, string>> = {
  401: LOGIN_HINT,
  503: CAMPAIGN_ERROR.notConfigured,
};

/**
 * The campaigns and the server's mode. While a campaign is sending, or finished
 * minutes ago and may still get failure reports, it refreshes itself. A refresh
 * never overlaps the one before it, and a failed refresh keeps the last list. A
 * failed reload that the page asked for (after a change) is shown as `stale`,
 * and then the list is retried every 15 seconds until it works.
 */
export function useCampaignList() {
  const [payload, setPayload] = useState<CampaignsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const hasPayload = useRef(false);
  const inFlight = useRef(false);
  const rerun = useRef(false);
  const waiters = useRef<Array<() => void>>([]);
  const alive = useRef(true);

  /**
   * `asked`: the page needs a list that includes a change it just made. When a
   * load is running, an asked load waits for it and runs once more; the promise
   * ends after that run. A poll that finds a load running just skips.
   */
  const load = useCallback(async function run(asked: boolean): Promise<void> {
    if (inFlight.current) {
      if (!asked) return;
      rerun.current = true;
      return new Promise<void>((resolve) => waiters.current.push(resolve));
    }
    inFlight.current = true;
    try {
      const res = await fetch(LIST_URL);
      if (!alive.current) return;
      if (!res.ok) throw new Error(`status ${res.status}`, { cause: res.status });
      const data = (await res.json()) as CampaignsPayload;
      hasPayload.current = true;
      setPayload(data);
      setError(null);
      setStale(false);
    } catch (failure) {
      if (!alive.current) return;
      if (!hasPayload.current) {
        const status = failure instanceof Error && typeof failure.cause === 'number' ? failure.cause : 0;
        setError(FIRST_LOAD_ERROR[status] ?? LOAD_ERROR);
      } else if (asked) {
        setStale(true);
      }
    } finally {
      inFlight.current = false;
      const queued = waiters.current;
      if (rerun.current && alive.current) {
        rerun.current = false;
        waiters.current = [];
        await run(true);
      }
      for (const resolve of queued) resolve();
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load(false);
    return () => {
      alive.current = false;
    };
  }, [load]);

  const hasChanging = payload?.campaigns.some((c) => c.status === 'sending' || c.settling) ?? false;
  const refreshing = hasChanging || stale;
  useEffect(() => {
    if (!refreshing) return;
    const timer = setInterval(() => void load(false), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refreshing, load]);

  const reload = useCallback(() => load(true), [load]);
  return { payload, error, stale, reload };
}
