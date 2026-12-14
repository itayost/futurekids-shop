'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CampaignsPayload } from '@/lib/wa-marketing/types';

const LIST_URL = '/api/admin/whatsapp/campaigns';
const REFRESH_MS = 15_000;
export const LOAD_ERROR = 'שגיאה בטעינת הקמפיינים';
export const LOGIN_HINT = 'יש להתחבר דרך עמוד האדמין';

/**
 * The campaigns and the server's mode. While a campaign is sending it refreshes
 * itself; a refresh never overlaps the one before it, and a failed refresh
 * keeps the last list.
 */
export function useCampaignList() {
  const [payload, setPayload] = useState<CampaignsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasPayload = useRef(false);
  const inFlight = useRef(false);
  const rerun = useRef(false);
  const alive = useRef(true);

  /** `queue`: when a load is running, load once more after it, so a change just made is seen. */
  const load = useCallback(async (queue: boolean) => {
    if (inFlight.current) {
      if (queue) rerun.current = true;
      return;
    }
    inFlight.current = true;
    try {
      const res = await fetch(LIST_URL);
      if (!alive.current) return;
      if (res.ok) {
        hasPayload.current = true;
        setPayload((await res.json()) as CampaignsPayload);
        setError(null);
      } else if (!hasPayload.current) {
        setError(res.status === 401 ? LOGIN_HINT : LOAD_ERROR);
      }
    } catch {
      if (alive.current && !hasPayload.current) setError(LOAD_ERROR);
    } finally {
      inFlight.current = false;
      if (rerun.current && alive.current) {
        rerun.current = false;
        void load(false);
      }
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load(false);
    return () => {
      alive.current = false;
    };
  }, [load]);

  const hasSending = payload?.campaigns.some((campaign) => campaign.status === 'sending') ?? false;
  useEffect(() => {
    if (!hasSending) return;
    const timer = setInterval(() => void load(false), REFRESH_MS);
    return () => clearInterval(timer);
  }, [hasSending, load]);

  const reload = useCallback(() => load(true), [load]);
  return { payload, error, reload };
}
