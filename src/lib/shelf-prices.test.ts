import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { bundleProducts, topicSetProducts } from './bundle-contents';
import { priceCart } from './cart-pricing';
import { PRICE_BOUNDARIES, PRICE_WINDOWS, PROMO_CSS } from './price-clock';
import { bundles, getProductById, hostBundle, hostTopicBundle, riddlesBook } from './products';
import { bundlePrices, pairPrices, riddlesPrices, shippingLine, type ShownPrice } from './shelf-prices';

const book = (id: string) => getProductById(id)!;

// Everything the shelf and the bundle pages sell, with what its button adds.
const OFFERS: [string, ShownPrice[], { id: string; price: number }[]][] = [
  ['books bundle', bundlePrices(bundles[0]), bundleProducts(bundles[0])],
  ['researchers bundle', bundlePrices(bundles[1]), bundleProducts(bundles[1])],
  ['experts bundle', bundlePrices(bundles[2]), bundleProducts(bundles[2])],
  ['host bundle', bundlePrices(hostBundle), bundleProducts(hostBundle)],
  ['host bundle, one topic', bundlePrices(hostTopicBundle), topicSetProducts('ai-book')],
  ['ai pair', pairPrices(book('ai-book'), book('ai-workbook')), [book('ai-book'), book('ai-workbook')]],
  ['riddles', riddlesPrices(), [riddlesBook]],
];

// The real hide rules, from globals.css (sale) and the generated promo CSS.
const CSS = readFileSync(fileURLToPath(new URL('../app/globals.css', import.meta.url)), 'utf8') + PROMO_CSS;
const RULE = /html(?::not\(\[([a-z0-9-]+)\]\)|\[([a-z0-9-]+)\])\s+\.([a-z0-9-]+)\s*\{\s*display:\s*none/g;
const RULES = [...CSS.matchAll(RULE)].map(([, shutAttr, openAttr, cls]) => ({ shutAttr, openAttr, cls }));

function shownAt(prices: ShownPrice[], now: number): ShownPrice[] {
  const open = new Set(PRICE_WINDOWS.filter((w) => now >= w.startsAt && now < w.endsAt).map((w) => w.attr));
  return prices.filter(({ className }) => {
    const own = new Set(className.split(' '));
    return !RULES.some((r) => own.has(r.cls) && ((r.shutAttr && !open.has(r.shutAttr)) || (r.openAttr && open.has(r.openAttr))));
  });
}

const DURING_SALE = Date.parse('2026-12-07T12:00:00+02:00');
const AFTER_SALE = Date.parse('2026-12-16T00:00:00+02:00');

describe.each(OFFERS)('%s', (_name, prices, contents) => {
  const lines = contents.map(({ id, price }) => ({ productId: id, quantity: 1, price }));

  it('shows one price on each side of every price change, and it is what the cart charges', () => {
    for (const now of PRICE_BOUNDARIES.flatMap((b) => [b - 1, b])) {
      const shown = shownAt(prices, now);
      expect(shown, new Date(now).toISOString()).toHaveLength(1);
      expect(shown[0].now, new Date(now).toISOString()).toBe(priceCart(lines, now).total);
    }
  });

  it('names nothing after the sale', () => expect(shownAt(prices, AFTER_SALE)[0].tag).toBeNull());
});

// The riddles book strikes its ₪120 list price, not the ₪102 it costs after.
describe.each(OFFERS.filter(([name]) => name !== 'riddles'))('%s during the sale', (_name, prices, contents) => {
  const lines = contents.map(({ id, price }) => ({ productId: id, quantity: 1, price }));

  it('names the sale and strikes the regular price', () => {
    const [shown] = shownAt(prices, DURING_SALE);
    expect(shown.tag).toBe('מבצע חנוכה');
    expect(shown.was).toBe(priceCart(lines, AFTER_SALE).total);
  });
});

describe('riddles', () => {
  it('names the sale and strikes ₪120 during it', () => {
    const [shown] = shownAt(riddlesPrices(), DURING_SALE);
    expect(shown).toMatchObject({ now: 102, was: 120, tag: 'מבצע חנוכה' });
  });

  it('shows a plain ₪102 after it', () => {
    const [shown] = shownAt(riddlesPrices(), AFTER_SALE);
    expect(shown).toMatchObject({ now: 102, was: null, tag: null });
  });
});

describe('the price struck after the sale', () => {
  it('is what the products cost apart, for a bundle that advertises it', () =>
    expect(shownAt(bundlePrices(bundles[1]), AFTER_SALE)[0]).toMatchObject({ now: 270, was: 315 }));

  it('is nothing for the host bundle and for single products', () => {
    for (const prices of [bundlePrices(hostBundle), bundlePrices(hostTopicBundle), OFFERS[5][1], riddlesPrices()]) {
      expect(shownAt(prices, AFTER_SALE)[0].was).toBeNull();
    }
  });
});

describe('shippingLine', () => {
  it.each([
    [380, 'משלוח חינם, גם עד הבית'],
    [300, 'משלוח חינם, גם עד הבית'],
    [299, 'משלוח חינם לנקודת חלוקה'],
    [120, 'משלוח חינם לנקודת חלוקה'],
    [119, null],
    [105, null],
  ])('for ₪%i is %s', (price, text) => expect(shippingLine(price)).toBe(text));
});
