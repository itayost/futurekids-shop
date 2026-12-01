import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { priceVariants, type PriceVariant } from './price-variants';
import { PRICE_BOUNDARIES, PRICE_WINDOWS, PROMO_CSS } from './price-clock';
import { priceOf } from './sale';
import { riddlesBook } from './products';

// The real hide rules, from globals.css (sale) and the generated promo CSS:
// `html:not([attr]) .class` hides while a window is shut, `html[attr] .class`
// while it is open.
const GLOBAL_CSS = readFileSync(fileURLToPath(new URL('../app/globals.css', import.meta.url)), 'utf8');
const RULE = /html(?::not\(\[([a-z0-9-]+)\]\)|\[([a-z0-9-]+)\])\s+\.([a-z0-9-]+)\s*\{\s*display:\s*none/g;
const RULES = [...(GLOBAL_CSS + PROMO_CSS).matchAll(RULE)].map(([, shutAttr, openAttr, cls]) => ({ shutAttr, openAttr, cls }));

function openAt(now: number): Set<string> {
  return new Set(PRICE_WINDOWS.filter((w) => now >= w.startsAt && now < w.endsAt).map((w) => w.attr));
}

function isShown(variant: PriceVariant, open: Set<string>): boolean {
  const own = new Set(variant.className.split(' ').filter(Boolean));
  return !RULES.some(
    (r) => own.has(r.cls) && ((r.shutAttr && !open.has(r.shutAttr)) || (r.openAttr && open.has(r.openAttr)))
  );
}

function shownAt(variants: PriceVariant[], when: string | number): PriceVariant[] {
  const now = typeof when === 'number' ? when : Date.parse(when);
  return variants.filter((v) => isShown(v, openAt(now)));
}

describe('priceVariants for the riddles book', () => {
  const variants = priceVariants(riddlesBook);

  it('finds the hide rules it relies on', () => {
    const classes = new Set(RULES.map((r) => r.cls));
    for (const v of variants) for (const c of v.className.split(' ').filter(Boolean)) expect(classes).toContain(c);
  });

  it('shows exactly one price on each side of every price change, and it is what the cart charges', () => {
    const moments = [...PRICE_BOUNDARIES.flatMap((b) => [b - 1, b]), Date.parse('2027-06-01T12:00:00+03:00')];
    for (const now of moments) {
      const shown = shownAt(variants, now);
      expect(shown, new Date(now).toISOString()).toHaveLength(1);
      expect(shown[0].price, new Date(now).toISOString()).toBe(priceOf(riddlesBook, now));
    }
  });

  it('keeps the launch price while it overlaps the Hanukkah sale', () => {
    const [shown] = shownAt(variants, '2026-11-30T23:59:59+02:00');
    expect(shown).toMatchObject({ key: 'promo', price: 102, was: 120, label: 'מחיר השקה', noCoupons: true });
  });

  it('names the Hanukkah sale from the moment the launch price ends', () => {
    for (const when of ['2026-12-01T00:00:00+02:00', '2026-12-15T23:59:59+02:00']) {
      const [shown] = shownAt(variants, when);
      expect(shown).toMatchObject({ key: 'sale', price: 102, was: 120, label: 'מחיר חנוכה', percent: 15, noCoupons: true });
    }
  });

  it('returns to the list price when the sale ends', () => {
    const [shown] = shownAt(variants, '2026-12-16T00:00:00+02:00');
    expect(shown).toMatchObject({ key: 'regular', price: 120, was: null, label: null, noCoupons: false });
  });
});

describe('priceVariants for other products', () => {
  it('has a sale and a list price when there is no promo', () => {
    const variants = priceVariants({ id: 'plain', price: 100 });
    expect(variants.map((v) => [v.key, v.className, v.price])).toEqual([
      ['sale', 'when-sale', 85],
      ['regular', 'when-regular', 100],
    ]);
  });

  it('has only the list price, always shown, when excluded from the sale', () => {
    const variants = priceVariants({ id: 'excluded', price: 100, excludeFromSale: true });
    expect(variants).toEqual([
      { key: 'regular', className: '', price: 100, was: null, label: null, percent: null, noCoupons: false },
    ]);
  });
});
