'use client';

import { createContext, useCallback, useContext, useMemo } from 'react';
import { fetchEmailAttention } from '@/lib/admin/emails-api';
import type { Attention } from '@/lib/admin/whatsapp';
import { fetchAttention } from '@/lib/admin/whatsapp-api';
import { useLoaded } from './useLoaded';

interface AttentionContextValue {
  // What waits for the owner in WhatsApp. Nothing, as long as it is not known.
  attention: Attention;
  // The WhatsApp screens see a change first.
  report: (attention: Attention) => void;
  // An email send stopped and waits for the owner.
  emailStopped: boolean;
  // The email screens ask again after they change a send.
  reloadEmailAttention: () => Promise<void>;
}

const NOTHING: Attention = { waiting: 0, stopped: false };

const AttentionContext = createContext<AttentionContextValue>({
  attention: NOTHING,
  report: () => {},
  emailStopped: false,
  reloadEmailAttention: async () => {},
});

export const useAttention = () => useContext(AttentionContext);

// The marks on the menu. When one does not load, the menu works without it.
export function AttentionProvider({ children }: { children: React.ReactNode }) {
  const { data, show } = useLoaded(fetchAttention);
  const { data: email, reload: reloadEmailAttention } = useLoaded(fetchEmailAttention);
  const report = useCallback((attention: Attention) => void show(() => attention), [show]);
  const value = useMemo(
    () => ({ attention: data ?? NOTHING, report, emailStopped: email?.stopped ?? false, reloadEmailAttention }),
    [data, report, email, reloadEmailAttention]
  );
  return <AttentionContext value={value}>{children}</AttentionContext>;
}
