'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchEmail } from '@/lib/admin/emails-api';
import type { EmailPayload } from '@/lib/email-campaigns/admin-types';
import { useIsHere } from '../useIsHere';
import { useEmails } from './EmailsProvider';

// How often a send that is going out is looked at again.
const WHILE_SENDING_MS = 10 * 1000;

// One email as the server holds it, and a way to load it again. With `follow`
// it loads again by itself while the email is being sent, and stops when the
// status changes or the screen closes.
export function useEmailRecord(id: number, follow = false) {
  const { guarded } = useEmails();
  const [record, setRecord] = useState<EmailPayload | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Only the answer to the last question counts.
  const latest = useRef(0);
  const underWay = useRef(0);
  const isHere = useIsHere();

  const reload = useCallback(async () => {
    latest.current += 1;
    const mine = latest.current;
    underWay.current += 1;
    try {
      const loaded = await guarded(fetchEmail(id));
      if (mine !== latest.current || !isHere.current) return;
      setRecord(loaded);
      setLoadFailed(false);
    } catch (error) {
      if (mine !== latest.current || !isHere.current) return;
      console.error('The email did not load:', error);
      setLoadFailed(true);
    } finally {
      underWay.current -= 1;
    }
  }, [guarded, id, isHere]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const isSending = follow && record?.email.status === 'sending';
  useEffect(() => {
    if (!isSending) return;
    // On a slow line the loads would pile up, each dropping the one before it.
    const timer = setInterval(() => {
      if (underWay.current === 0) void reload();
    }, WHILE_SENDING_MS);
    return () => clearInterval(timer);
  }, [isSending, reload]);

  return { record, loadFailed, reload };
}
