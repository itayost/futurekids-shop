'use client';

import { useId, useState, type FormEvent } from 'react';

interface SendConfirmProps {
  /** People the message would reach now, from the server. */
  count: number;
  dailyCap: number;
  /** The server's mode: nobody receives the message. */
  dryRun: boolean;
  sending: boolean;
  /** Something that changed and needs a second look, such as a new count. */
  notice: string | null;
  error: string | null;
  onSend: () => void;
}

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#545454]';

function sendingLine(count: number): string {
  return count === 1
    ? 'ההודעה תישלח לאדם אחד. לאישור מקלידים 1.'
    : `ההודעה תישלח ל-${count} אנשים. לאישור מקלידים ${count}.`;
}

/**
 * The last step before a campaign starts: the person types the number of
 * people. The number is never filled in, so a send is a deliberate act. A new
 * count remounts this component (key), which clears what was typed.
 */
export function SendConfirm({ count, dailyCap, dryRun, sending, notice, error, onSend }: SendConfirmProps) {
  const [typed, setTyped] = useState('');
  const inputId = useId();
  const matches = typed.trim() === String(count);
  const ready = matches && !sending;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) onSend();
  };

  if (count === 0) {
    return (
      <div className="space-y-3">
        <p className="font-bold">כל מי שברשימה כבר קיבל את ההודעה הזאת, או שהרשימה ריקה.</p>
        {notice && (
          <p role="status" className="rounded-xl border-4 border-[#545454] bg-amber-50 p-3 font-bold">
            {notice}
          </p>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {notice && (
        <p role="status" className="rounded-xl border-4 border-[#545454] bg-amber-50 p-3 font-bold">
          {notice}
        </p>
      )}
      <p className="font-bold">{sendingLine(count)}</p>
      {count > dailyCap && (
        <p className="text-gray-700">
          {`נשלחות עד ${dailyCap} הודעות ביממה, אז זה ייקח כ-${Math.ceil(count / dailyCap)} ימים.`}
        </p>
      )}
      {dryRun && <p className="font-bold text-amber-800">מצב ניסיון: ההודעה לא תישלח ללקוחות.</p>}

      <div className="space-y-1">
        <label htmlFor={inputId} className="block font-black">
          מספר האנשים
        </label>
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          className={`w-40 rounded-lg border-2 border-[#545454] px-3 py-2 text-start ${FOCUS}`}
        />
      </div>

      {error && (
        <p role="alert" className="font-bold text-red-600">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!ready}
        className={`inline-flex items-center rounded-full border-2 border-[#545454] bg-[#545454] px-6 py-2 font-bold text-white hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
      >
        {sending ? 'שולחים...' : dryRun ? 'התחלת ניסיון' : 'שליחה'}
      </button>
    </form>
  );
}
