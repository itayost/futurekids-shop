'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { isFocusedPath, isWhatsappPath } from '@/lib/admin/path';
import { AdminHeader } from './AdminHeader';
import { AdminLogin } from './AdminLogin';
import { AdminMenu } from './AdminMenu';
import { AttentionProvider } from './AttentionProvider';
import { OrdersProvider } from './orders/OrdersProvider';
import { ERROR } from './styles';
import { UnsavedNotes, UnsavedProvider } from './UnsavedProvider';
import { SignedOutContext } from './useLoaded';

type Session = 'checking' | 'out' | 'in';

async function isSignedIn(): Promise<boolean> {
  try {
    const { authenticated } = (await (await fetch('/api/admin/auth')).json()) as { authenticated: boolean };
    return authenticated;
  } catch {
    return false;
  }
}

async function signOut(): Promise<boolean> {
  try {
    return (await fetch('/api/admin/auth', { method: 'DELETE' })).ok;
  } catch {
    return false;
  }
}

function Frame({ onSignedOut, children }: { onSignedOut: () => void; children: React.ReactNode }) {
  const pathname = usePathname();
  const focused = isFocusedPath(pathname);
  const [signOutFailed, setSignOutFailed] = useState(false);

  const leave = async () => {
    const done = await signOut();
    setSignOutFailed(!done);
    if (done) onSignedOut();
  };

  return (
    <>
      <AdminHeader onSignOut={leave} />
      {signOutFailed && (
        <p role="alert" className={`${ERROR} mx-4 mt-4`}>
          היציאה לא הצליחה, החשבון עדיין פתוח במכשיר הזה. כדאי לנסות שוב.
        </p>
      )}
      {/* The WhatsApp screens say it themselves, under their tabs. */}
      {!isWhatsappPath(pathname) && <UnsavedNotes />}
      <div className={focused ? 'pb-10' : 'pb-28 md:pb-12'}>{children}</div>
      {!focused && <AdminMenu place="bottom" />}
    </>
  );
}

// The frame of every admin page: one login, one menu, and one copy of the
// what the menu counts. The API checks the session on its own; this only decides
// what to show.
export function AdminShell({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session>('checking');

  useEffect(() => {
    let isOpen = true;
    isSignedIn().then((signedIn) => {
      if (isOpen) setSession(signedIn ? 'in' : 'out');
    });
    return () => {
      isOpen = false;
    };
  }, []);

  const signedOut = useCallback(() => setSession('out'), []);

  return (
    <div className="admin-frame min-h-screen bg-cream-paper text-ink">
      <UnsavedProvider>
        {session === 'checking' && (
          <p role="status" className="py-24 text-center font-bold">
            טוען...
          </p>
        )}
        {session === 'out' && <AdminLogin onSignedIn={() => setSession('in')} />}
        {session === 'in' && (
          <SignedOutContext value={signedOut}>
            <OrdersProvider>
              <AttentionProvider>
                <Frame onSignedOut={signedOut}>{children}</Frame>
              </AttentionProvider>
            </OrdersProvider>
          </SignedOutContext>
        )}
      </UnsavedProvider>
    </div>
  );
}
