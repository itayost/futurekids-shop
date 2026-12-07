import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const PIXEL_ID = '1234567890';

let storage: Map<string, string>;
let calls: unknown[][];

async function load() {
  return import('./pixel');
}

beforeEach(() => {
  vi.resetModules();
  storage = new Map();
  calls = [];
  vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', PIXEL_ID);
  vi.stubGlobal('window', { fbq: (...args: unknown[]) => void calls.push(args) });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// GTM loads a second Pixel on the same page, and a plain fbq('track', ...)
// reaches every Pixel that was initialized. The site's own events must reach
// only the site Pixel.
describe('site events go only to the site Pixel', () => {
  it('sends AddToCart with trackSingle', async () => {
    const { trackAddToCart } = await load();
    trackAddToCart({ content_name: 'Kit', content_ids: ['p1'], value: 290 });
    expect(calls).toEqual([
      [
        'trackSingle',
        PIXEL_ID,
        'AddToCart',
        { content_name: 'Kit', content_ids: ['p1'], content_type: 'product', value: 290, currency: 'ILS' },
      ],
    ]);
  });

  it('sends InitiateCheckout with trackSingle', async () => {
    const { trackInitiateCheckout } = await load();
    trackInitiateCheckout({ content_ids: ['p1', 'p2'], num_items: 2, value: 580 });
    expect(calls).toEqual([
      ['trackSingle', PIXEL_ID, 'InitiateCheckout', { content_ids: ['p1', 'p2'], num_items: 2, value: 580, currency: 'ILS' }],
    ]);
  });

  it('sends Purchase with trackSingle and keeps the eventID for deduplication', async () => {
    const { trackPurchase } = await load();
    trackPurchase({ event_id: 'order-1', content_ids: ['p1'], num_items: 1, value: 290 });
    expect(calls).toEqual([
      [
        'trackSingle',
        PIXEL_ID,
        'Purchase',
        { content_ids: ['p1'], num_items: 1, value: 290, currency: 'ILS' },
        { eventID: 'order-1' },
      ],
    ]);
  });

  it('sends Lead with trackSingle', async () => {
    const { trackLead } = await load();
    trackLead();
    expect(calls).toEqual([['trackSingle', PIXEL_ID, 'Lead']]);
  });

  it('sends Contact with trackSingle', async () => {
    const { trackContact } = await load();
    trackContact();
    expect(calls).toEqual([['trackSingle', PIXEL_ID, 'Contact']]);
  });

  it('sends PageView on in-site navigation with trackSingle', async () => {
    const { trackPageView } = await load();
    trackPageView();
    expect(calls).toEqual([['trackSingle', PIXEL_ID, 'PageView']]);
  });
});

describe('when nothing is sent', () => {
  it('sends nothing after the visitor declined', async () => {
    storage.set('cookie_consent', 'declined');
    const { trackAddToCart, trackPurchase, trackPageView } = await load();
    trackAddToCart({ content_name: 'Kit', content_ids: ['p1'], value: 290 });
    trackPurchase({ event_id: 'order-1', content_ids: ['p1'], num_items: 1, value: 290 });
    trackPageView();
    expect(calls).toEqual([]);
  });

  it('sends nothing when the site Pixel ID is missing, so events never fall through to another Pixel', async () => {
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '');
    const { trackAddToCart, trackLead } = await load();
    trackAddToCart({ content_name: 'Kit', content_ids: ['p1'], value: 290 });
    trackLead();
    expect(calls).toEqual([]);
  });
});

describe('pixelInitScript', () => {
  it('initializes the site Pixel and sends the first PageView only to it', async () => {
    const { pixelInitScript } = await load();
    const script = pixelInitScript(PIXEL_ID);
    expect(script).toContain(`fbq('init', '${PIXEL_ID}');`);
    expect(script).toContain(`fbq('trackSingle', '${PIXEL_ID}', 'PageView');`);
    expect(script).not.toContain("fbq('track',");
  });
});
