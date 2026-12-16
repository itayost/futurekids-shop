'use client';

import { createContext, useCallback, useContext, useMemo } from 'react';
import type { Attention } from '@/lib/admin/whatsapp';
import { fetchAttention } from '@/lib/admin/whatsapp-api';
import { useLoaded } from './useLoaded';

interface AttentionContextValue {
  // What waits for the owner in WhatsApp. Nothing, as long as it is not known.
  attention: Attention;
  // The WhatsApp screens see a change first.
  report: (attention: Attention) => void;
}

const NOTHING: Attention = { waiting: 0, stopped: false };

const AttentionContext = createContext<AttentionContextValue>({ attention: NOTHING, report: () => {} });

export const useAttention = () => useContext(AttentionContext);

// The mark on the menu. When it does not load, the menu works without it.
export function AttentionProvider({ children }: { children: React.ReactNode }) {
  const { data, show } = useLoaded(fetchAttention);
  const report = useCallback((attention: Attention) => void show(() => attention), [show]);
  const value = useMemo(() => ({ attention: data ?? NOTHING, report }), [data, report]);
  return <AttentionContext value={value}>{children}</AttentionContext>;
}
