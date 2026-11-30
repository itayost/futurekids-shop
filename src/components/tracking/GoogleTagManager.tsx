'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Script from 'next/script';
import { getConsent } from '@/lib/consent';
import { initConsent, pushEvent, updateConsent } from '@/lib/tracking/data-layer';
import { sanitizeUrl } from '@/lib/tracking/page-url';

const RAW_GTM_ID = process.env.NEXT_PUBLIC_GTM_ID;
// The id is written into an inline script, so accept only a real container id.
const GTM_ID = RAW_GTM_ID && /^GTM-[A-Z0-9]+$/.test(RAW_GTM_ID) ? RAW_GTM_ID : null;

function gtmSnippet(id: string): string {
  return `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${id}');`;
}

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

// The GTM web container, loaded once for the whole site. Like GA and the Meta
// Pixel it stays off for a visitor who declined; one who declines later gets a
// Consent Mode "denied" update, since a loaded container cannot be unloaded.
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

  if (!GTM_ID || !allowed) return null;

  return <Script id="gtm" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: gtmSnippet(GTM_ID) }} />;
}
