import { trackingAllowed } from '@/lib/consent';

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

// GTM loads another Pixel on the same page, and a plain fbq('track', ...)
// reaches every Pixel that was initialized. The site's own events use
// trackSingle so they reach only the site Pixel.
function sitePixelId(): string | undefined {
  return process.env.NEXT_PUBLIC_META_PIXEL_ID || undefined;
}

function trackSingle(event: string, ...rest: unknown[]) {
  const pixelId = sitePixelId();
  if (!pixelId || typeof window === 'undefined' || !window.fbq || !trackingAllowed()) return;
  window.fbq('trackSingle', pixelId, event, ...rest);
}

// The inline snippet that loads fbevents.js, initializes the site Pixel and
// sends the first PageView to it.
export function pixelInitScript(pixelId: string): string {
  return `
    !function(f,b,e,v,n,t,s)
    {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};
    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
    n.queue=[];t=b.createElement(e);t.async=!0;
    t.src=v;s=b.getElementsByTagName(e)[0];
    s.parentNode.insertBefore(t,s)}(window, document,'script',
    'https://connect.facebook.net/en_US/fbevents.js');
    fbq('init', '${pixelId}');
    fbq('trackSingle', '${pixelId}', 'PageView');
  `;
}

export function trackPageView() {
  trackSingle('PageView');
}

export function trackAddToCart(params: {
  content_name: string;
  content_ids: string[];
  value: number;
}) {
  trackSingle('AddToCart', {
    content_name: params.content_name,
    content_ids: params.content_ids,
    content_type: 'product',
    value: params.value,
    currency: 'ILS',
  });
}

export function trackInitiateCheckout(params: {
  content_ids: string[];
  num_items: number;
  value: number;
}) {
  trackSingle('InitiateCheckout', {
    content_ids: params.content_ids,
    num_items: params.num_items,
    value: params.value,
    currency: 'ILS',
  });
}

export function trackPurchase(params: {
  event_id: string;
  content_ids: string[];
  num_items: number;
  value: number;
}) {
  trackSingle('Purchase', {
    content_ids: params.content_ids,
    num_items: params.num_items,
    value: params.value,
    currency: 'ILS',
  }, { eventID: params.event_id });
}

export function trackLead() {
  trackSingle('Lead');
}

export function trackContact() {
  trackSingle('Contact');
}

export function getFbCookies(): { fbc: string | null; fbp: string | null } {
  if (typeof document === 'undefined') return { fbc: null, fbp: null };

  const cookies = document.cookie.split('; ');
  let fbc: string | null = null;
  let fbp: string | null = null;

  for (const cookie of cookies) {
    if (cookie.startsWith('_fbc=')) fbc = cookie.slice(5);
    if (cookie.startsWith('_fbp=')) fbp = cookie.slice(5);
  }

  return { fbc, fbp };
}
