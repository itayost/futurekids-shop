'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Script from 'next/script';
import { getConsent } from '@/lib/consent';
import { initConsent, pushEvent, updateConsent } from '@/lib/tracking/data-layer';
import { containerId, gtmNoscriptUrl, gtmSnippet } from '@/lib/tracking/gtm';
import { sanitizeUrl } from '@/lib/tracking/page-url';

// Set on Vercel Production only, so previews and local runs load nothing.
const GTM_ID = containerId(process.env.NEXT_PUBLIC_GTM_ID);

// One page_view per page, on the first load and on every in-site navigation.
// The referrer is the previous page, or document.referrer on the first load.
function usePageViews() {
  const pathname = usePathname();
  const lastUrl = useRef<string | null>(null);

  useEffect(() => {
    const url = sanitizeUrl(window.location.href);
    if (url === lastUrl.current) return;
    const referrer = lastUrl.current ?? sanitizeUrl(document.referrer);
    lastUrl.current = url;

    pushEvent('page_view', {
      page_location: url,
      page_path: pathname,
      page_title: document.title,
      page_referrer: referrer,
    });
  }, [pathname]);
}

// The GTM web container, loaded once for the whole site. Like the Meta Pixel it
// stays off for a visitor who declined; one who declines later gets a Consent
// Mode "denied" update, since a loaded container cannot be unloaded. Without
// JavaScript there is no cookie banner to decline, so the noscript frame stays.
export default function GoogleTagManager() {
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    initConsent();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- consent lives in localStorage, readable only after mount
    setAllowed(getConsent() !== 'declined');

    const handleConsentChange = () => {
      updateConsent();
      setAllowed(getConsent() !== 'declined');
    };

    window.addEventListener('consent-changed', handleConsentChange);
    return () => window.removeEventListener('consent-changed', handleConsentChange);
  }, []);

  usePageViews();

  if (!GTM_ID) return null;

  return (
    <>
      <noscript>
        <iframe
          src={gtmNoscriptUrl(GTM_ID)}
          title="Google Tag Manager"
          height="0"
          width="0"
          style={{ display: 'none', visibility: 'hidden' }}
        />
      </noscript>
      {allowed && <Script id="gtm" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: gtmSnippet() }} />}
    </>
  );
}
