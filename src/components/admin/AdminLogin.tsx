'use client';

import { useState } from 'react';
import { Lock } from 'lucide-react';
import { CARD, PRIMARY } from './styles';

const WRONG_PASSWORD = 401;
const TOO_MANY_TRIES = 429;

function errorFor(status: number): string {
  if (status === WRONG_PASSWORD) return 'הסיסמה לא נכונה. כדאי לבדוק את השפה במקלדת.';
  if (status === TOO_MANY_TRIES) return 'יותר מדי ניסיונות. אפשר לנסות שוב בעוד רבע שעה.';
  return 'הכניסה לא הצליחה. כדאי לנסות שוב.';
}

async function signIn(password: string): Promise<string | null> {
  try {
    const response = await fetch('/api/admin/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    return response.ok ? null : errorFor(response.status);
  } catch {
    return 'אין חיבור לאתר. כדאי לבדוק את האינטרנט ולנסות שוב.';
  }
}

export function AdminLogin({ onSignedIn }: { onSignedIn: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const problem = await signIn(password);
    setBusy(false);
    setError(problem);
    if (!problem) onSignedIn();
  };

  return (
    <div className="flex justify-center px-4 py-16">
      <form onSubmit={submit} className={`${CARD} flex w-full max-w-md flex-col gap-5 p-6 sm:p-8`}>
        <h1 className="flex items-center gap-3 text-2xl font-black text-ink-strong">
          <Lock aria-hidden className="h-7 w-7 text-marker-pink-deep" />
          ניהול KidCode
        </h1>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="admin-password" className="text-[15px] font-bold text-ink-strong">
            סיסמה
          </label>
          <input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            dir="ltr"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'admin-password-error' : undefined}
            className="input-brutal min-h-[50px] w-full bg-field-fill px-3 text-right text-ink-strong"
          />
          {error && (
            <p id="admin-password-error" role="alert" className="text-[15px] font-bold text-brick">
              {error}
            </p>
          )}
        </div>
        <button type="submit" disabled={busy} className={PRIMARY}>
          {busy ? 'רגע...' : 'כניסה'}
        </button>
      </form>
    </div>
  );
}
