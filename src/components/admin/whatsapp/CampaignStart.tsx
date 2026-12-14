'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MessagePreview } from '@/components/admin/whatsapp/MessagePreview';
import { SendConfirm } from '@/components/admin/whatsapp/SendConfirm';
import type { MarketingMessage, MessagesPayload } from '@/lib/wa-marketing/types';

interface CampaignStartProps {
  /** The `message` value from the address, as written. */
  messageParam: string;
  dryRun: boolean;
  dailyCap: number;
  /** The campaign was created: the page leaves this view and shows the list. */
  onStarted: () => void;
  /** It is unclear whether a campaign started: the page checks the list. */
  onUnclear: () => void;
}

type Loaded =
  | { state: 'loading' }
  | { state: 'refused' }
  | { state: 'failed'; text: string }
  | { state: 'ready'; message: MarketingMessage; count: number };

const MESSAGES_URL = '/api/admin/whatsapp/messages';
const CAMPAIGNS_URL = '/api/admin/whatsapp/campaigns';
const REFUSED = 'אפשר לשלוח רק הודעה ש-Meta אישרה.';
const MESSAGES_ERROR = 'שגיאה בטעינת ההודעות';
const COUNT_ERROR = 'שגיאה בספירת הרשימה';
const START_ERROR = 'שגיאה בהתחלת הקמפיין. נסו שוב.';
const UNCLEAR = 'לא ברור אם הקמפיין התחיל. כדאי לבדוק ברשימת הקמפיינים לפני ששולחים שוב.';
const LINK = 'font-bold underline text-gray-700 hover:text-[#545454]';

function parseId(text: string): number | null {
  const value = /^[1-9]\d*$/.test(text) ? Number(text) : NaN;
  return Number.isSafeInteger(value) ? value : null;
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await res.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Loads the message and the count together; the person has to reach both. */
async function loadStart(messageId: number): Promise<Loaded> {
  try {
    const [messagesRes, countRes] = await Promise.all([
      fetch(MESSAGES_URL),
      fetch(`${CAMPAIGNS_URL}/audience?messageId=${messageId}`),
    ]);
    if (!messagesRes.ok) return { state: 'failed', text: MESSAGES_ERROR };
    const { messages } = (await messagesRes.json()) as MessagesPayload;
    const message = messages.find((m) => m.id === messageId);
    if (!message || message.status !== 'approved') return { state: 'refused' };

    const count = countRes.ok ? (await readJson(countRes))?.count : undefined;
    if (typeof count !== 'number') return { state: 'failed', text: COUNT_ERROR };
    return { state: 'ready', message, count };
  } catch {
    return { state: 'failed', text: MESSAGES_ERROR };
  }
}

export function CampaignStart({ messageParam, dryRun, dailyCap, onStarted, onUnclear }: CampaignStartProps) {
  const messageId = parseId(messageParam);
  const [loaded, setLoaded] = useState<Loaded>(messageId === null ? { state: 'refused' } : { state: 'loading' });
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A ref, not state: two clicks in one frame must still send once.
  const sendingRef = useRef(false);

  useEffect(() => {
    if (messageId === null) return;
    let active = true;
    void loadStart(messageId).then((result) => {
      if (active) setLoaded(result);
    });
    return () => {
      active = false;
    };
  }, [messageId]);

  const send = async () => {
    if (loaded.state !== 'ready' || messageId === null || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    setNotice(null);

    let keepLocked = false;
    try {
      const res = await fetch(CAMPAIGNS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId, confirmedCount: loaded.count }),
      });
      const body = await readJson(res);

      if (res.status === 201 && body) {
        keepLocked = true;
        onStarted();
      } else if (res.status === 409 && typeof body?.count === 'number') {
        const count = body.count;
        setLoaded({ ...loaded, count });
        setNotice(`הרשימה השתנתה בינתיים. עכשיו יש בה ${count} אנשים.`);
      } else if (body && typeof body.error === 'string') {
        setError(body.error);
      } else if (res.ok || res.status >= 500) {
        setError(UNCLEAR);
        onUnclear();
      } else {
        setError(START_ERROR);
      }
    } catch {
      setError(UNCLEAR);
      onUnclear();
    } finally {
      if (!keepLocked) {
        sendingRef.current = false;
        setSending(false);
      }
    }
  };

  if (loaded.state === 'loading') return <p className="text-center font-bold text-gray-500">טוען...</p>;
  if (loaded.state === 'failed') return <p className="font-bold text-red-600">{loaded.text}</p>;
  if (loaded.state === 'refused') {
    return (
      <div className="space-y-2">
        <p className="font-bold">{REFUSED}</p>
        <Link href="/admin/whatsapp/messages" className={LINK}>
          חזרה להודעות
        </Link>
      </div>
    );
  }

  return (
    <section aria-label="שליחה לרשימה" className="grid gap-6 md:grid-cols-2">
      <MessagePreview body={loaded.message.body} imageUrl={loaded.message.imageUrl} buttonLabel={loaded.message.button?.label ?? ''} />
      <SendConfirm
        key={loaded.count}
        count={loaded.count}
        dailyCap={dailyCap}
        dryRun={dryRun}
        sending={sending}
        notice={notice}
        error={error}
        onSend={send}
      />
    </section>
  );
}
