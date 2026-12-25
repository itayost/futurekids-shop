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
      <h2 id="club-popup-title" className="whitespace-nowrap text-base font-black leading-snug text-ink-strong md:whitespace-normal md:text-2xl md:[text-wrap:balance]">
        מבצע {SALE.name} באתר KidCode!
      </h2>
      <p className="mt-1 flex items-center justify-center gap-2.5 whitespace-nowrap text-ink-strong md:mt-3 md:block">
        <span className="block text-[42px] font-black leading-none tabular-nums md:text-6xl">
          <span className="text-2xl md:text-3xl">עד </span>
          {SALE.percent}%
        </span>
        <span className="text-start text-base font-black leading-tight md:mt-1 md:block md:text-center md:text-xl">
          הנחה <br className="md:hidden" />
          לחברי מועדון
        </span>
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
      {/* Laid out to fit without scrolling: the offer above the form on phones,
          beside it from md up. The inner box scrolls only on screens too short
          for that, inside the rounded frame. */}
      <div
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-hidden rounded-3xl border-4 border-ink bg-white hard-shadow-lg animate-scale-in md:max-w-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={dismiss}
          className="absolute left-1.5 top-1.5 z-10 flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/10"
          aria-label="סגירה"
        >
          <X aria-hidden className="h-6 w-6" />
        </button>
        <div className="w-full overflow-y-auto md:grid md:grid-cols-[2fr_3fr]">
          <div
            className={`border-ink px-10 py-2.5 text-center max-md:border-b-4 md:flex md:flex-col md:items-center md:justify-center md:border-e-4 md:px-6 md:py-8 ${
              offer.kind === 'sale' ? 'bg-[#facc15]' : 'bg-pink-wash'
            }`}
          >
            {/* Its pale letters are lost on the yellow of a sale. */}
            <span className={`mb-4 hidden md:inline-block ${offer.kind === 'sale' ? 'rounded-full border-2 border-ink bg-white px-4 py-1.5' : ''}`}>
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

          <div className="px-4 pb-1.5 pt-3 md:self-center md:px-7 md:py-6">
            {step === 'form' ? (
              <ClubForm offer={offer} onJoined={() => setStep('success')} onDismiss={dismiss} />
            ) : (
              <ClubWelcome offer={offer} onClose={() => setVisible(false)} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
