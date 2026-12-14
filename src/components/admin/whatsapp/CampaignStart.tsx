'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MessagePreview } from '@/components/admin/whatsapp/MessagePreview';
import { SendConfirm } from '@/components/admin/whatsapp/SendConfirm';
import { loadCampaignStart, readJson, type Loaded } from '@/components/admin/whatsapp/loadCampaignStart';
import { parsePositiveId } from '@/lib/wa-marketing/campaign-api';

interface CampaignStartProps {
  /** The `message` value from the address, as written. Give the component `key={messageParam}`. */
  messageParam: string;
  /** The server's mode as the page last saw it: sent with the start, so a change is caught. */
  dryRun: boolean;
  dailyCap: number;
  /** A campaign of this message is already open in the server's mode. */
  hasOpenCampaign: boolean;
  /** The campaign was created, in the mode shown. The page leaves this view. */
  onStarted: (dryRun: boolean) => void;
  /** The state may differ from what is shown, so the page loads the list again. */
  onReload: () => void;
}

const CAMPAIGNS_URL = '/api/admin/whatsapp/campaigns';
const REFUSED = 'אפשר לשלוח רק הודעה ש-Meta אישרה.';
const ALREADY_OPEN = 'כבר יש קמפיין פתוח עם ההודעה הזאת.';
const START_ERROR = 'שגיאה בהתחלת הקמפיין. נסו שוב.';
const UNCLEAR = 'לא ברור אם הקמפיין התחיל. כדאי לבדוק ברשימת הקמפיינים לפני ששולחים שוב.';
const LINK = 'font-bold underline text-gray-700 hover:text-[#545454]';

function changedCountText(count: number): string {
  const now = count === 0 ? 'עכשיו אין בה למי לשלוח.' : count === 1 ? 'עכשיו יש בה אדם אחד.' : `עכשיו יש בה ${count} אנשים.`;
  return `הרשימה השתנתה בינתיים. ${now}`;
}

export function CampaignStart({ messageParam, dryRun, dailyCap, hasOpenCampaign, onStarted, onReload }: CampaignStartProps) {
  const messageId = parsePositiveId(messageParam);
  const [loaded, setLoaded] = useState<Loaded>(messageId === null ? { state: 'refused' } : { state: 'loading' });
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A new form (and so an empty number) each time this changes; focus goes to it once asked.
  const [formVersion, setFormVersion] = useState(0);
  const [focusNumber, setFocusNumber] = useState(false);
  // A ref, not state: two events in one frame must still send once.
  const sendingRef = useRef(false);

  useEffect(() => {
    if (messageId === null) return;
    let active = true;
    void loadCampaignStart(messageId).then((result) => {
      if (active) setLoaded(result);
    });
    return () => {
      active = false;
    };
  }, [messageId]);

  /** After this the number has to be typed again, which makes another send a deliberate act. */
  const clearFocusRequest = useCallback(() => setFocusNumber(false), []);
  const askAgain = () => {
    setFormVersion((version) => version + 1);
    setFocusNumber(true);
  };

  /** The message may have lost its approval: when it did, the form goes and the server's text stays. */
  const recheckMessage = async (id: number) => {
    const result = await loadCampaignStart(id);
    if (result.state === 'refused') setLoaded(result);
  };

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
        body: JSON.stringify({ messageId, confirmedCount: loaded.count, dryRun }),
      });
      const body = await readJson(res);

      if (res.status === 201 && body) {
        keepLocked = true;
        onStarted(dryRun);
        return;
      }
      if (res.status === 409 && typeof body?.count === 'number') {
        setLoaded({ ...loaded, count: body.count });
        setNotice(changedCountText(body.count));
        askAgain();
      } else if (body && typeof body.error === 'string') {
        setError(body.error);
        // The state may have changed (mode, message, open campaign), or a campaign may exist.
        if (res.status === 409 || res.status >= 500) {
          onReload();
          if (res.status === 409 && messageId !== null) void recheckMessage(messageId);
          askAgain();
        }
      } else if (res.ok || res.status >= 500) {
        setError(UNCLEAR);
        onReload();
        askAgain();
      } else {
        setError(START_ERROR);
      }
    } catch {
      setError(UNCLEAR);
      onReload();
      askAgain();
    } finally {
      if (!keepLocked) {
        sendingRef.current = false;
        setSending(false);
      }
    }
  };

  if (loaded.state === 'loading') return <p className="text-center font-bold text-gray-500">טוען...</p>;
  if (loaded.state === 'failed') {
    return (
      <p role="alert" className="font-bold text-red-600">
        {loaded.text}
      </p>
    );
  }
  if (loaded.state === 'refused') {
    return (
      <div className="space-y-2">
        <p className="font-bold">{REFUSED}</p>
        {error && (
          <p role="alert" className="font-bold text-red-600">
            {error}
          </p>
        )}
        <Link href="/admin/whatsapp/messages" className={LINK}>
          חזרה להודעות
        </Link>
      </div>
    );
  }

  const { message, count } = loaded;
  return (
    <section aria-label="שליחה לרשימה" className="space-y-4">
      <h2 className="text-xl font-black">{message.title}</h2>
      <div className="grid gap-6 md:grid-cols-2">
        <MessagePreview body={message.body} imageUrl={message.imageUrl} buttonLabel={message.button?.label ?? ''} />
        <div className="space-y-3">
          {/* On the page before it has text, so that a screen reader announces the text. */}
          <div role="status" data-testid="start-notice">
            {notice && <p className="rounded-xl border-4 border-[#545454] bg-amber-50 p-3 font-bold">{notice}</p>}
          </div>
          {hasOpenCampaign ? (
            <p className="font-bold">{ALREADY_OPEN}</p>
          ) : (
            <SendConfirm
              key={`${count}-${formVersion}`}
              count={count}
              dailyCap={dailyCap}
              dryRun={dryRun}
              sending={sending}
              error={error}
              focusOnMount={focusNumber}
              onFocused={clearFocusRequest}
              onSend={send}
            />
          )}
        </div>
      </div>
    </section>
  );
}
