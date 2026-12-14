'use client';

import { useId, useRef, useState, type FormEvent } from 'react';

interface TestSendProps {
  /** An approved message. */
  messageId: number;
}

type Result = { kind: 'ok' | 'error'; text: string } | null;

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#545454]';
const SENT = 'Meta קיבלה את ההודעה. היא אמורה להגיע תוך דקה.';
const DRY_RUN = 'מצב ניסיון: ההודעה לא נשלחה.';
const UNCLEAR = 'לא ברור אם ההודעה נשלחה. כדאי לבדוק בטלפון לפני ששולחים שוב.';
const FAILED = 'שגיאה בשליחת הניסיון. נסו שוב.';
const SERVER_ERROR = 500;

async function readBody(res: { json: () => Promise<unknown> }): Promise<Record<string, unknown> | null> {
  try {
    const body = await res.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Sends an approved message to one number that is on the list, before it goes to everyone. */
export function TestSend({ messageId }: TestSendProps) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result>(null);
  // A ref, not state: two events in one frame must still send once.
  const sendingRef = useRef(false);
  const fieldId = useId();

  const send = async () => {
    setResult(null);
    try {
      const res = await fetch(`/api/admin/whatsapp/messages/${messageId}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const body = await readBody(res);
      if (res.ok && body && typeof body.sent === 'boolean') {
        setResult({ kind: 'ok', text: body.sent ? SENT : DRY_RUN });
      } else if (body && typeof body.error === 'string') {
        setResult({ kind: 'error', text: body.error });
      } else {
        setResult({ kind: 'error', text: res.ok || res.status >= SERVER_ERROR ? UNCLEAR : FAILED });
      }
    } catch {
      setResult({ kind: 'error', text: UNCLEAR });
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sendingRef.current || phone.trim() === '') return;
    sendingRef.current = true;
    setSending(true);
    try {
      await send();
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`text-sm font-bold text-gray-600 underline hover:text-[#545454] ${FOCUS}`}
      >
        ניסיון על מספר אחד
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border-2 border-[#545454] bg-gray-50 p-3">
      <div className="space-y-1">
        <label htmlFor={fieldId} className="block font-black">
          מספר טלפון
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={fieldId}
            // The button that opened the form is gone, so the focus comes here.
            autoFocus
            type="tel"
            dir="ltr"
            autoComplete="off"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            className={`w-full max-w-[14rem] rounded-lg border-2 border-[#545454] px-3 py-2 text-start ${FOCUS}`}
          />
          <button
            type="submit"
            disabled={sending}
            className={`rounded-full border-2 border-[#545454] bg-[#545454] px-4 py-1.5 font-bold text-white hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
          >
            {sending ? 'שולחים...' : 'שליחת ניסיון'}
          </button>
        </div>
      </div>
      <p className="text-sm text-gray-600">מי שמקבל ניסיון יקבל גם את הקמפיין.</p>
      {/* On the page before it has text, so that a screen reader announces the text. */}
      <div role="status">{result?.kind === 'ok' && <p className="font-bold text-green-800">{result.text}</p>}</div>
      <div role="alert">{result?.kind === 'error' && <p className="font-bold text-red-600">{result.text}</p>}</div>
    </form>
  );
}
