# Product Shelf and Bundle Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the homepage trilogy section with the approved product shelf, rebuild `/bundle` as the approved chooser page, and add the host bundle (`/bundle/host`) with its prices.

**Architecture:** Bundles stay what they are today: plain books and workbooks in the cart, priced by `computeBundleDiscount`. The host bundle is a fourth trilogy tier (3 books + 4 of each workbook) and a per-topic set (1 book + 4 of its workbooks). Pages are prerendered with the sale and the regular price, and the head clock shows the one in force.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Tailwind, Vitest.

**Spec:** the approved mockups of the homepage shelf, the bundle chooser and the host bundle page.

## Global Constraints

- List prices: host bundle ₪380, one topic ₪160. Sale: ₪323 and ₪136 (15% off, rounded down).
- `orders.bundle_name` is `varchar(100)`: no bundle name may exceed 100 characters.
- Hebrew, RTL. No end dates in any sale copy. Sale label on the new pages: `מבצע ${SALE.name}`.
- A price shown must equal what `priceCart` charges for the same contents, during the sale and outside it.
- Shelf order: researchers bundle, host bundle, encryption, AI, algorithms, riddles.
- `/bundle?selected=0|1|2` keeps working.
- No client names in commits or the PR.

## Review Focus

- Lopsided carts (3 books + 4/4/1 workbooks): the customer gets the best split, never less than before.
- Very large quantities: pricing stays constant-time, checkout has no quantity cap.
- A bundle name longer than 100 characters breaks checkout.
- A shipping line that differs between sale and regular price (experts: ₪272 pickup, ₪320 home).
- `?selected=` with junk (`abc`, `9`, `-1`): falls back to the researchers bundle.

---

### Task 1: Host bundle prices

**Files:** Modify `src/lib/products.ts`, `src/lib/bundle-discount.ts`; Test `src/lib/bundle-discount.test.ts`, `src/lib/cart-pricing.test.ts`

**Interfaces — Produces:** `hostBundle`, `hostTopicBundle` (`{ id, name, price, savings, workbookQuantity }`, the first also `bookIds`, `workbookIds`); `BUNDLE_TIERS` with the host tier first; `TOPIC_SET = { name, plural, workbooks: 4, discount: 35, saleDiscount: 27 }`; unchanged `computeBundleDiscount(items, { sale })`.

- [x] Failing tests: `cart(1,4)` is 205 named `מארז בית מארח` (sale 166); one topic 1+4 is 35 named `מארז נושא אחד` (sale 27); three books + 4/4/1 workbooks is 70; `priceCart` gives 380/323 and 160/136; names stay within 100 characters for quantities up to 999; tiers mirror `[...bundles, hostBundle]`; optimality against an exhaustive search over lopsided carts, in both price sets; a quantity of 1e9 returns at once.
- [x] Run them, see them fail, implement, run the suite.

Algorithm: take every host bundle the cart allows, then search the few split choices left (at most 3 whole workbook sets remain, or no whole book set), give leftovers to topic sets, then plain book sets.

### Task 2: Shown prices and contents

**Files:** Create `src/lib/shelf-prices.ts`, `src/lib/bundle-contents.ts` and their tests

**Interfaces — Produces:** `ShownPrice = { key: 'sale' | 'promo' | 'regular'; className: string; now: number; was: number | null; tag: string | null }`; `pairPrices(book, workbook)`, `bundlePrices(bundle)`, `riddlesPrices()`: `ShownPrice[]`; `bundleProducts(bundle): Product[]`, `topicSetProducts(bookId): Product[]`.

- [x] Failing tests: for each card, the shown price at a moment in the sale and after it equals `priceCart(contents, moment).total`; contents counts are 6, 9, 15 and 5 units.
- [x] Run, fail, implement, pass.

### Task 3: Shop components and pages

**Files:** Create `src/components/shop/{ShopShelf,BundleCollage,TopicCollage,OptionCard,TopicSamples,PriceLine}.tsx`, `src/components/shop/topics.ts`, `src/components/shop/BundleChooser.tsx`, `src/components/shop/HostBundle.tsx`, `src/app/bundle/host/page.tsx`, `src/lib/bundle-selection.ts` + test; Modify `src/app/page.tsx`, `src/app/bundle/page.tsx`, `src/app/sitemap.ts`, `DESIGN.md`; Delete `src/components/BookWorkbookPairCard.tsx`, `src/components/BookComposite.tsx`

- [x] Failing test: `bundleIndexFrom('0'|'1'|'2')` returns the index; `null`, `'abc'`, `'9'`, `'-1'` return 1.
- [x] Port the approved mockups, wired to the cart and to both prices; keep the GTM events the old pages sent.
- [x] `vitest`, `tsc`, `eslint`, `next build`.

### Task 4: Verify in the browser

- [x] 360, 390, 768, 1024, 1440: matches the mockups, no overflow, no hydration errors.
- [x] Each add-to-cart: cart contents and total equal the price on the card, in the sale and after it (faked clock). No order is submitted: the local database is production.
