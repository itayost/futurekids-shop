'use client';

import { useEffect, useState } from 'react';
import type { ConnectionPayload } from '@/lib/wa-marketing/types';

const DRY_RUN_TEXT = 'מצב ניסיון: לא נשלחות הודעות ללקוחות';
const NOT_CONFIGURED_TEXT = 'הוואטסאפ עוד לא מוגדר באתר.';

function isConnectionPayload(value: unknown): value is ConnectionPayload {
  const state = (value as { state?: unknown } | null)?.state;
  if (state === 'not-configured') return true;
  if (state === 'error') return typeof (value as { reason?: unknown }).reason === 'string';
  if (state === 'connected') {
    const account = (value as { account?: unknown }).account;
    if (typeof account !== 'object' || account === null) return false;
    const { dailyLimit } = account as { dailyLimit?: unknown };
    return dailyLimit === null || typeof dailyLimit === 'number';
  }
  return false;
}

function describe(payload: ConnectionPayload): string {
  switch (payload.state) {
    case 'not-configured':
      return NOT_CONFIGURED_TEXT;
    case 'error':
      return `אין חיבור ל-WhatsApp: ${payload.reason}`;
    case 'connected': {
      const { dailyLimit } = payload.account;
      return dailyLimit === null
        ? 'המספר מחובר.'
        : `המספר מחובר. Meta מאפשרת עד ${dailyLimit.toLocaleString('he-IL')} אנשים ביממה.`;
    }
  }
}

/**
 * Shows whether the number is connected. It never breaks the page around it:
 * while loading, after a failed request and on an answer it does not know, it
 * renders nothing. A mode given by the page wins over the one in its own
 * answer, because the page asks again and this strip asks once.
 */
export function ConnectionStrip({ dryRun: shownDryRun }: { dryRun?: boolean } = {}) {
  const [payload, setPayload] = useState<ConnectionPayload | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch('/api/admin/whatsapp/connection');
        if (!res.ok) return;
        const body: unknown = await res.json();
        if (active && isConnectionPayload(body)) setPayload(body);
      } catch {
        // The strip is optional: the page works without it.
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  if (!payload) return null;

  const failed = payload.state !== 'connected';
  const dryRun = payload.state !== 'not-configured' && (shownDryRun ?? payload.dryRun);

  return (
    <div
      role="status"
      className={`mb-6 rounded-xl border-4 border-[#545454] p-3 font-bold ${failed ? 'bg-red-50' : 'bg-green-50'}`}
    >
      <p>{describe(payload)}</p>
      {dryRun && <p className="text-sm text-gray-600">{DRY_RUN_TEXT}</p>}
    </div>
  );
}
