'use client';

import { useState, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import Script from 'next/script';
import { getConsent } from '@/lib/consent';
import { pixelInitScript, trackPageView } from '@/lib/pixel';

const PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID;

export default function MetaPixel() {
  const [allowed, setAllowed] = useState(false);
  const pathname = usePathname();
  const previousPathname = useRef<string | null>(null);

  useEffect(() => {
    setAllowed(getConsent() !== 'declined');

    const handleConsentChange = () => {
      const declined = getConsent() === 'declined';
      setAllowed(!declined);
      if (declined && window.fbq) {
        window.fbq('consent', 'revoke');
      }
    };

    window.addEventListener('consent-changed', handleConsentChange);
    return () => window.removeEventListener('consent-changed', handleConsentChange);
  }, []);

  // PageView on client-side navigations; the initial one fires in the inline snippet.
  useEffect(() => {
    if (previousPathname.current !== null && previousPathname.current !== pathname) {
      if (allowed) trackPageView();
    }
    previousPathname.current = pathname;
  }, [pathname, allowed]);

  if (!PIXEL_ID || !allowed) return null;

  return (
    <>
      <Script
        id="meta-pixel"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{ __html: pixelInitScript(PIXEL_ID) }}
      />
      <noscript>
        <img
          height="1"
          width="1"
          style={{ display: 'none' }}
          src={`https://www.facebook.com/tr?id=${PIXEL_ID}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
    </>
  );
}
