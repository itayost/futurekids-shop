'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import { getConsent } from '@/lib/consent';
import { SALE } from '@/lib/sale';
import { POPUP_DELAY_MS, clubPopupOffer, isExcludedPath, isPopupEligible, type ClubOffer } from '@/lib/club-popup';
import { ClubForm } from './club-popup/ClubForm';
import { ClubWelcome } from './club-popup/ClubWelcome';
import { readState, writeState } from './club-popup/storage';

// A link to this opens the popup for whoever asks for it, also after they
// closed it or joined: the admin screens send the owner here.
const CLUB_HASH = '#club';

// The form-step headline while a sale runs: the campaign, then the percentage
// big enough to read from across the room.
function SaleHeadline() {
  return (
    <>
      <h2 id="club-popup-title" className="text-2xl font-black text-ink-strong">
        מבצע {SALE.name} באתר KidCode!
      </h2>
      <p className="mt-2 text-ink-strong">
        <span className="block text-6xl font-black leading-none tabular-nums">
          <span className="text-3xl">עד </span>
          {SALE.percent}%
        </span>
        <span className="mt-1 block text-xl font-black">הנחה לחברי מועדון</span>
      </p>
    </>
  );
}

export default function ClubPopup() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState<'form' | 'success'>('form');
  // Fixed when the popup opens, so the copy cannot flip under the reader if the
  // sale happens to end while it is open.
  const [offer, setOffer] = useState<ClubOffer>(() => clubPopupOffer(Date.now()));

  const open = useCallback(() => {
    setOffer(clubPopupOffer(Date.now()));
    setStep('form');
    setVisible(true);
  }, []);

  // Schedule the popup: only on eligible pages, only after the cookie banner
  // has been answered (consent.ts broadcasts 'consent-changed'), then a short
  // delay. Renders nothing until a client effect flips visibility, so there is
  // no hydration mismatch.
  useEffect(() => {
    if (visible) return;
    if (!isPopupEligible(readState(), Date.now(), pathname)) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const startTimer = () => {
      timer = setTimeout(open, POPUP_DELAY_MS);
    };

    const onConsentChanged = () => startTimer();
    if (getConsent() === null) {
      window.addEventListener('consent-changed', onConsentChanged);
    } else {
      startTimer();
    }

    return () => {
      window.removeEventListener('consent-changed', onConsentChanged);
      if (timer) clearTimeout(timer);
    };
  }, [pathname, visible, open]);

  useEffect(() => {
    const openByLink = () => {
      if (window.location.hash !== CLUB_HASH || isExcludedPath(pathname)) return;
      // Asked once: closing it, or coming back to the page, must not open it again.
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      open();
    };
    openByLink();
    window.addEventListener('hashchange', openByLink);
    return () => window.removeEventListener('hashchange', openByLink);
  }, [pathname, open]);

  // Never keep the popup open on checkout/payment pages.
  useEffect(() => {
    if (visible && isExcludedPath(pathname)) {
      setVisible(false);
    }
  }, [pathname, visible]);

  const dismiss = useCallback(() => {
    // Whoever joined, now or before, stays a member.
    if (readState()?.status !== 'joined') {
      writeState({ status: 'dismissed', ts: Date.now() });
    }
    setVisible(false);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    document.addEventListener('keydown', handleEsc);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleEsc);
      document.body.style.overflow = 'unset';
    };
  }, [visible, dismiss]);

  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-[#545454]/60 backdrop-blur-sm animate-fade-in"
      onClick={dismiss}
      role="dialog"
      aria-modal="true"
      aria-labelledby="club-popup-title"
    >
      <div
        className="bg-white border-4 border-ink rounded-3xl max-w-md w-full max-h-[90vh] overflow-y-auto hard-shadow-lg animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`relative rounded-t-2xl border-b-4 border-ink px-14 pb-4 pt-4 text-center ${
            offer.kind === 'sale' ? 'bg-[#facc15]' : 'bg-pink-wash'
          }`}
        >
          <button
            onClick={dismiss}
            className="absolute left-2 top-2 flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-white/50"
            aria-label="סגירה"
          >
            <X aria-hidden className="h-6 w-6" />
          </button>
          {/* Its pale letters are lost on the yellow of a sale. */}
          <span className={`mb-2 inline-block ${offer.kind === 'sale' ? 'rounded-full border-2 border-ink bg-white px-4 py-1.5' : ''}`}>
            <Image src="/logo.png" alt="KidCode" width={112} height={28} className="h-auto w-28" />
          </span>
          {step === 'form' && offer.kind === 'sale' ? (
            <SaleHeadline />
          ) : (
            <h2 id="club-popup-title" className="text-2xl font-black leading-tight text-ink-strong [text-wrap:balance]">
              {step === 'form' ? '10% הנחה על ההזמנה הראשונה' : 'איזה כיף שהצטרפת!'}
            </h2>
          )}
        </div>

        <div className="p-5">
          {step === 'form' ? (
            <ClubForm offer={offer} onJoined={() => setStep('success')} onDismiss={dismiss} />
          ) : (
            <ClubWelcome offer={offer} onClose={() => setVisible(false)} />
          )}
        </div>
      </div>
    </div>
  );
}
