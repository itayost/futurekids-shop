'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { readJson } from '@/components/admin/whatsapp/loadCampaignStart';
import { LOGIN_HINT } from '@/components/admin/whatsapp/useCampaignList';

interface RemovePersonProps {
  /** The number was removed: the page loads its list again. */
  onRemoved: () => void;
}

type Result = { kind: 'ok' | 'error'; text: string } | null;

const REMOVE_URL = '/api/admin/whatsapp/opt-outs';
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#545454]';
const REMOVED = 'המספר הוסר.';
const FAILED = 'ההסרה לא הושלמה. נסו שוב.';
const UNAUTHORIZED = 401;

/** Null when the number was removed, otherwise what to tell the owner. Safe to repeat. */
async function requestRemoval(phone: string): Promise<string | null> {
  try {
    const res = await fetch(REMOVE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    if (res.status === UNAUTHORIZED) return LOGIN_HINT;
    const body = await readJson(res);
    if (res.ok && body?.removed === true) return null;
    return typeof body?.error === 'string' ? body.error : FAILED;
  } catch {
    return FAILED;
  }
}

/** Takes one number off all marketing, for a person who asked in words the webhook does not act on. */
export function RemovePerson({ onRemoved }: RemovePersonProps) {
  const [phone, setPhone] = useState('');
  const [removing, setRemoving] = useState(false);
  const [result, setResult] = useState<Result>(null);
  // A ref, not state: two events in one frame must still send once.
  const removingRef = useRef(false);
  const titleId = useId();
  const fieldId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (removingRef.current || phone.trim() === '') return;
    removingRef.current = true;
    setRemoving(true);
    setResult(null);

    const problem = await requestRemoval(phone.trim());
    removingRef.current = false;
    setRemoving(false);
    if (problem !== null) return setResult({ kind: 'error', text: problem });
    setResult({ kind: 'ok', text: REMOVED });
    setPhone('');
    onRemoved();
  };

  return (
    <section aria-labelledby={titleId} className="mb-8 rounded-xl border-4 border-[#545454] bg-white p-4 hard-shadow">
      <h2 id={titleId} className="mb-3 text-xl font-black">
        הסרת מספר
      </h2>
      <form onSubmit={submit} className="space-y-2">
        <div className="space-y-1">
          <label htmlFor={fieldId} className="block font-bold">
            מספר טלפון
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={fieldId}
              type="tel"
              dir="ltr"
              autoComplete="off"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className={`w-full max-w-[14rem] rounded-lg border-2 border-[#545454] px-3 py-2 text-start ${FOCUS}`}
            />
            <button
              type="submit"
              disabled={removing}
              className={`rounded-full border-2 border-[#545454] bg-[#545454] px-4 py-1.5 font-bold text-white hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
            >
              {removing ? 'מסירים...' : 'הסרה מהרשימה'}
            </button>
          </div>
        </div>
        <p className="text-sm text-gray-600">
          מי שמוסר לא יקבל יותר הודעות שיווקיות בוואטסאפ ובמייל. אי אפשר לבטל מכאן.
        </p>
        {/* On the page before it has text, so that a screen reader announces the text. */}
        <div role="status">{result?.kind === 'ok' && <p className="font-bold text-green-800">{result.text}</p>}</div>
        <div role="alert">{result?.kind === 'error' && <p className="font-bold text-red-600">{result.text}</p>}</div>
      </form>
    </section>
  );
}
