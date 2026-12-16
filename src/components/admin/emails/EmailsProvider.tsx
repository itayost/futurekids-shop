'use client';

import { createContext, useCallback, useContext, useMemo } from 'react';
import { fetchEmails } from '@/lib/admin/emails-api';
import type { EmailsPayload } from '@/lib/email-campaigns/admin-types';
import { useAttention } from '../AttentionProvider';
import { useLoaded } from '../useLoaded';

interface EmailsContextValue {
  // null until the list is here.
  payload: EmailsPayload | null;
  now: Date;
  loadFailed: boolean;
  // Loads the list and the mark on the menu again.
  reload: () => Promise<void>;
  // Runs a request, and shows the login when the session is over.
  guarded: <T>(work: Promise<T>) => Promise<T>;
}

const EmailsContext = createContext<EmailsContextValue | null>(null);

export function useEmails(): EmailsContextValue {
  const value = useContext(EmailsContext);
  if (!value) throw new Error('useEmails needs an EmailsProvider');
  return value;
}

// One copy of the emails for every email screen.
export function EmailsProvider({ children }: { children: React.ReactNode }) {
  const { data, now, loadFailed, reload: reloadList, guarded } = useLoaded(fetchEmails);
  const { reloadEmailAttention } = useAttention();

  const reload = useCallback(async () => {
    await Promise.all([reloadList(), reloadEmailAttention()]);
  }, [reloadList, reloadEmailAttention]);

  const value = useMemo(() => ({ payload: data, now, loadFailed, reload, guarded }), [data, now, loadFailed, reload, guarded]);
  return <EmailsContext value={value}>{children}</EmailsContext>;
}
