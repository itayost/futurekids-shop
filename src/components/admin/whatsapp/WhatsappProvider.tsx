'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { attention, type SendingState } from '@/lib/admin/whatsapp';
import { fetchMessages, fetchSends } from '@/lib/admin/whatsapp-api';
import type { CampaignsPayload, MarketingMessage, MessagesPayload } from '@/lib/wa-marketing/types';
import { useAttention } from '../AttentionProvider';
import { useLoaded } from '../useLoaded';

const FOLLOW_EVERY_MS = 15 * 1000;

interface WhatsappContextValue {
  isSetUp: boolean;
  // Both null until the messages and their sends are here.
  state: SendingState | null;
  server: Omit<CampaignsPayload, 'campaigns'> | null;
  // False when Meta could not be asked what it thinks of the messages.
  isFresh: boolean;
  canAttachImage: boolean;
  now: Date;
  loadFailed: boolean;
  reload: () => Promise<void>;
  // Shows a message as it is known to be now, and loads again.
  showMessage: (message: MarketingMessage) => void;
  hideMessage: (id: number) => void;
  // Runs a request, and shows the login when the session is over.
  guarded: <T>(work: Promise<T>) => Promise<T>;
  // What just happened, for the list to say.
  notice: string | null;
  setNotice: (notice: string | null) => void;
}

// What the list announced belongs to the list: a screen that opens after it
// starts without it.
export function useFreshNotice() {
  const { setNotice } = useWhatsapp();
  useEffect(() => setNotice(null), [setNotice]);
}

const withMessage = (message: MarketingMessage) => (payload: MessagesPayload) => {
  const isKnown = payload.messages.some(({ id }) => id === message.id);
  const messages = isKnown
    ? payload.messages.map((other) => (other.id === message.id ? message : other))
    : [message, ...payload.messages];
  return { ...payload, messages };
};

const withoutMessage = (id: number) => (payload: MessagesPayload) => ({
  ...payload,
  messages: payload.messages.filter((other) => other.id !== id),
});

const WhatsappContext = createContext<WhatsappContextValue | null>(null);

export function useWhatsapp(): WhatsappContextValue {
  const value = useContext(WhatsappContext);
  if (!value) throw new Error('useWhatsapp needs a WhatsappProvider');
  return value;
}

// One copy of the messages and of their sends for every WhatsApp screen.
export function WhatsappProvider({ children }: { children: React.ReactNode }) {
  const messages = useLoaded(fetchMessages);
  const sends = useLoaded(fetchSends);
  const { report } = useAttention();
  const [notice, setNotice] = useState<string | null>(null);

  const server = sends.data === 'not-set-up' ? null : sends.data;
  const state = useMemo<SendingState | null>(
    () => messages.data && server && { messages: messages.data.messages, campaigns: server.campaigns, dryRun: server.dryRun },
    [messages.data, server]
  );

  // A send moves by itself, and a few minutes after it ends Meta may still
  // report people it did not reach. A list that failed to load is tried again.
  const isMoving = server?.campaigns.some(({ status, settling }) => status === 'sending' || settling) ?? false;
  const shouldFollow = isMoving || (sends.loadFailed && server !== null);
  const { refresh } = sends;
  useEffect(() => {
    if (!shouldFollow) return;
    const timer = setInterval(refresh, FOLLOW_EVERY_MS);
    return () => clearInterval(timer);
  }, [shouldFollow, refresh]);

  const { waiting, stopped } = state ? attention(state) : { waiting: null, stopped: false };
  useEffect(() => {
    if (waiting !== null) report({ waiting, stopped });
  }, [waiting, stopped, report]);

  const reloadMessages = messages.reload;
  const reloadSends = sends.reload;
  const reload = useCallback(async () => {
    await Promise.all([reloadMessages(), reloadSends()]);
  }, [reloadMessages, reloadSends]);

  const { show } = messages;
  const showMessage = useCallback((message: MarketingMessage) => void show(withMessage(message)), [show]);
  const hideMessage = useCallback((id: number) => void show(withoutMessage(id)), [show]);

  const value = useMemo(
    () => ({
      isSetUp: sends.data !== 'not-set-up',
      state,
      server,
      isFresh: messages.data?.refreshed ?? true,
      canAttachImage: messages.data?.imagesEnabled ?? false,
      now: sends.now,
      loadFailed: messages.loadFailed || sends.loadFailed,
      reload,
      showMessage,
      hideMessage,
      guarded: sends.guarded,
      notice,
      setNotice,
    }),
    [
      sends.data,
      sends.now,
      sends.loadFailed,
      sends.guarded,
      state,
      server,
      messages.data,
      messages.loadFailed,
      reload,
      showMessage,
      hideMessage,
      notice,
    ]
  );

  return <WhatsappContext value={value}>{children}</WhatsappContext>;
}
