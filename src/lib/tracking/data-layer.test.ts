import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Layer = unknown[];

let storage: Map<string, string>;
let win: { dataLayer?: Layer };

// Each test gets a fresh module, so the once-per-page consent default resets.
async function load() {
  return import('./data-layer');
}

const layer = () => win.dataLayer ?? [];
const asArray = (entry: unknown) => Array.from(entry as ArrayLike<unknown>);

beforeEach(() => {
  vi.resetModules();
  storage = new Map();
  win = {};
  vi.stubGlobal('window', win);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('consent', () => {
  it('sends the consent default first, granted while the visitor has not declined', async () => {
    const { pushEvent } = await load();
    pushEvent('page_view', { page_path: '/' });
    expect(asArray(layer()[0])).toEqual([
      'consent',
      'default',
      { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' },
    ]);
    expect(layer()[1]).toEqual({ event: 'page_view', page_path: '/' });
  });

  it('sends the default only once per page', async () => {
    const { initConsent } = await load();
    initConsent();
    initConsent();
    expect(layer()).toHaveLength(1);
  });

  it('sends a denied update after the visitor declines', async () => {
    const { initConsent, updateConsent } = await load();
    initConsent();
    storage.set('cookie_consent', 'declined');
    updateConsent();
    expect(asArray(layer()[1])).toEqual([
      'consent',
      'update',
      { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' },
    ]);
  });
});

describe('GA4 opt-out', () => {
  const optOut = () => (win as Record<string, unknown>)['ga-disable-G-TEST123'];

  it('stops GA4 on the page once the visitor declines', async () => {
    vi.stubEnv('NEXT_PUBLIC_GA_MEASUREMENT_ID', 'G-TEST123');
    const { updateConsent } = await load();
    storage.set('cookie_consent', 'declined');
    updateConsent();
    expect(optOut()).toBe(true);
  });

  it('leaves GA4 on when the visitor accepts', async () => {
    vi.stubEnv('NEXT_PUBLIC_GA_MEASUREMENT_ID', 'G-TEST123');
    const { updateConsent } = await load();
    storage.set('cookie_consent', 'accepted');
    updateConsent();
    expect(optOut()).toBeUndefined();
  });
});

describe('pushEcommerce', () => {
  it('clears the previous ecommerce object before each commerce event', async () => {
    const { pushEcommerce } = await load();
    pushEcommerce('add_to_cart', { value: 75 });
    expect(layer().slice(1)).toEqual([{ ecommerce: null }, { event: 'add_to_cart', ecommerce: { value: 75 } }]);
  });

  it('pushes nothing once the visitor declined, and still moves on', async () => {
    storage.set('cookie_consent', 'declined');
    const { pushEcommerce, pushEvent } = await load();
    const done = vi.fn();
    pushEcommerce('add_payment_info', { value: 1 }, { onDone: done });
    pushEvent('page_view', {});
    expect(layer()).toEqual([]);
    expect(done).toHaveBeenCalledOnce();
  });

  it('moves on once when GTM calls back', async () => {
    vi.useFakeTimers();
    const { pushEcommerce } = await load();
    const done = vi.fn();
    pushEcommerce('add_payment_info', { value: 1 }, { onDone: done });
    const pushed = layer().at(-1) as { eventCallback: () => void; eventTimeout: number };
    pushed.eventCallback();
    pushed.eventCallback();
    vi.runAllTimers();
    expect(done).toHaveBeenCalledOnce();
    expect(pushed.eventTimeout).toBeGreaterThan(0);
  });

  it('moves on after the timeout when GTM never calls back', async () => {
    vi.useFakeTimers();
    const { pushEcommerce } = await load();
    const done = vi.fn();
    pushEcommerce('add_payment_info', { value: 1 }, { onDone: done });
    expect(done).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(done).toHaveBeenCalledOnce();
  });
});

describe('user data', () => {
  const USER = { email_address: 'a'.repeat(64), phone_number: 'b'.repeat(64) };
  const eventPushed = () => layer().find((entry) => (entry as { event?: string }).event === 'purchase');

  it('goes beside ecommerce for a buyer who accepted', async () => {
    vi.useFakeTimers();
    storage.set('cookie_consent', 'accepted');
    const { pushEcommerce } = await load();
    pushEcommerce('purchase', { value: 75 }, { userData: USER });
    expect(eventPushed()).toMatchObject({ event: 'purchase', ecommerce: { value: 75 }, user_data: USER });
  });

  it.each([
    ['has not answered the banner', null],
    ['declined', 'declined'],
  ])('is never pushed for a buyer who %s', async (_label, answer) => {
    if (answer) storage.set('cookie_consent', answer);
    const { pushEcommerce } = await load();
    pushEcommerce('purchase', { value: 75 }, { userData: USER });
    expect(JSON.stringify(layer())).not.toContain(USER.email_address);
    for (const entry of layer()) expect(entry).not.toHaveProperty('user_data');
  });

  it('leaves the event as it was when there is none', async () => {
    storage.set('cookie_consent', 'accepted');
    const { pushEcommerce } = await load();
    pushEcommerce('purchase', { value: 75 }, { userData: null });
    expect(eventPushed()).toEqual({ event: 'purchase', ecommerce: { value: 75 } });
  });

  it('is cleared once GTM has fired the tags, before moving on', async () => {
    vi.useFakeTimers();
    storage.set('cookie_consent', 'accepted');
    const { pushEcommerce } = await load();
    const lastWhenDone: unknown[] = [];
    pushEcommerce('purchase', { value: 75 }, { userData: USER, onDone: () => lastWhenDone.push(layer().at(-1)) });
    expect(layer()).not.toContainEqual({ user_data: null });
    (eventPushed() as { eventCallback: () => void }).eventCallback();
    expect(lastWhenDone).toEqual([{ user_data: null }]);
  });

  it('is cleared after the timeout when GTM never calls back', async () => {
    vi.useFakeTimers();
    storage.set('cookie_consent', 'accepted');
    const { pushEcommerce } = await load();
    pushEcommerce('purchase', { value: 75 }, { userData: USER });
    vi.runAllTimers();
    expect(layer().at(-1)).toEqual({ user_data: null });
  });
});
