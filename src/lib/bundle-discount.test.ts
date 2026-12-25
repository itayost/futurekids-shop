import { describe, it, expect } from 'vitest';
import {
  BUNDLE_BOOK_IDS,
  BUNDLE_TIERS,
  BUNDLE_WORKBOOK_IDS,
  LIBRARY,
  RIDDLES_BOOK_IDS,
  RIDDLES_PAIR,
  TOPIC_SET,
  computeBundleDiscount,
} from './bundle-discount';
import { bundles, getProductById, hostBundle, hostTopicBundle, libraryBundle, riddlesBundle } from './products';
import { salePriceOf } from './sale';

const BOOKS = ['ai-book', 'encryption-book', 'algorithms-book'];
const WORKBOOKS = ['ai-workbook', 'encryption-workbook', 'algorithms-workbook'];

// A cart holding `books` copies of every book title and `workbooks` copies of
// every workbook title, i.e. `books` complete book-triples.
const cart = (books: number, workbooks: number) => [
  ...BOOKS.map((productId) => ({ productId, quantity: books })),
  ...WORKBOOKS.map((productId) => ({ productId, quantity: workbooks })),
].filter((i) => i.quantity > 0);

// The same, with a quantity per title in the order ai, encryption, algorithms.
const lopsided = (books: number[], workbooks: number[]) => [
  ...BOOKS.map((productId, t) => ({ productId, quantity: books[t] })),
  ...WORKBOOKS.map((productId, t) => ({ productId, quantity: workbooks[t] })),
].filter((i) => i.quantity > 0);

describe('computeBundleDiscount', () => {
  it('no discount without all 3 books', () => {
    expect(computeBundleDiscount([{ productId: 'ai-book', quantity: 1 }]))
      .toEqual({ bundleDiscount: 0, bundleName: null });
  });

  it('extra copies of one title do not make a set', () => {
    expect(computeBundleDiscount([
      { productId: 'ai-book', quantity: 3 },
      { productId: 'encryption-book', quantity: 1 },
      { productId: 'algorithms-book', quantity: 1 },
    ])).toEqual({ bundleDiscount: 15, bundleName: 'מארז הספרים' });
  });

  it('15 for 3 books only', () =>
    expect(computeBundleDiscount(cart(1, 0)))
      .toEqual({ bundleDiscount: 15, bundleName: 'מארז הספרים' }));

  it('45 for 3 books + 1 of each workbook', () =>
    expect(computeBundleDiscount(cart(1, 1)))
      .toEqual({ bundleDiscount: 45, bundleName: 'מארז החוקרים הצעירים' }));

  it('85 for 3 books + 2 of each workbook', () =>
    expect(computeBundleDiscount(cart(1, 2)))
      .toEqual({ bundleDiscount: 85, bundleName: 'מארז המומחים' }));

  // The whole point of the optimal split: 6 books + 6 workbooks is two
  // researcher bundles (90), but splitting it as expert + books gives 100.
  it('6 books + 6 workbooks splits as expert + books, not two researchers', () =>
    expect(computeBundleDiscount(cart(2, 2)))
      .toEqual({ bundleDiscount: 100, bundleName: 'מארז המומחים + מארז הספרים' }));

  it('doubles the discount for 6 books with no workbooks', () =>
    expect(computeBundleDiscount(cart(2, 0)))
      .toEqual({ bundleDiscount: 30, bundleName: '2 מארזי ספרים' }));

  it('205 for 3 books + 4 of each workbook, the host bundle', () =>
    expect(computeBundleDiscount(cart(1, 4)))
      .toEqual({ bundleDiscount: 205, bundleName: 'מארז בית מארח' }));

  it('prices 3 of each workbook as an expert bundle', () =>
    expect(computeBundleDiscount(cart(1, 3)))
      .toEqual({ bundleDiscount: 85, bundleName: 'מארז המומחים' }));

  // Two expert bundles (170) hold the same products as a host bundle and a
  // books bundle (220), so the cart gets the better split.
  it('6 books + 12 workbooks splits as host + books, not two experts', () =>
    expect(computeBundleDiscount(cart(2, 4)))
      .toEqual({ bundleDiscount: 220, bundleName: 'מארז בית מארח + מארז הספרים' }));

  it('groups two identical bundles under a plural name', () =>
    expect(computeBundleDiscount(cart(2, 8)))
      .toEqual({ bundleDiscount: 410, bundleName: '2 מארזי בית מארח' }));

  it('mixes tiers when the workbooks do not divide evenly', () =>
    expect(computeBundleDiscount(cart(2, 3)))
      .toEqual({ bundleDiscount: 130, bundleName: 'מארז המומחים + מארז החוקרים הצעירים' }));

  it('ignores workbooks that have no book set to attach to', () =>
    expect(computeBundleDiscount([...WORKBOOKS.map((productId) => ({ productId, quantity: 2 }))]))
      .toEqual({ bundleDiscount: 0, bundleName: null }));

  it('sums duplicate line items for the same product', () =>
    expect(computeBundleDiscount([
      ...BOOKS.map((productId) => ({ productId, quantity: 1 })),
      ...BOOKS.map((productId) => ({ productId, quantity: 1 })),
    ])).toEqual({ bundleDiscount: 30, bundleName: '2 מארזי ספרים' }));
});

// A host bundle for one topic: a book and four of its workbooks.
describe('computeBundleDiscount for one topic', () => {
  it.each([
    ['ai', [1, 0, 0], [4, 0, 0]],
    ['encryption', [0, 1, 0], [0, 4, 0]],
    ['algorithms', [0, 0, 1], [0, 0, 4]],
  ])('35 for the %s book + 4 of its workbooks', (_topic, books, workbooks) =>
    expect(computeBundleDiscount(lopsided(books, workbooks)))
      .toEqual({ bundleDiscount: 35, bundleName: 'מארז נושא אחד' }));

  it('needs four workbooks of the same topic as the book', () => {
    expect(computeBundleDiscount(lopsided([1, 0, 0], [3, 0, 0])).bundleDiscount).toBe(0);
    expect(computeBundleDiscount(lopsided([1, 0, 0], [0, 4, 0])).bundleDiscount).toBe(0);
  });

  it('groups several topics under a plural name', () =>
    expect(computeBundleDiscount(lopsided([1, 1, 0], [4, 4, 0])))
      .toEqual({ bundleDiscount: 70, bundleName: '2 מארזי נושא אחד' }));

  it('names a topic set after the trilogy bundles', () =>
    expect(computeBundleDiscount(lopsided([2, 1, 1], [5, 1, 1])))
      .toEqual({ bundleDiscount: 80, bundleName: 'מארז החוקרים הצעירים + מארז נושא אחד' }));

  // Two topic sets (70) beat the researchers bundle (45) in the same cart.
  it('prefers topic sets when they are worth more than a trilogy bundle', () =>
    expect(computeBundleDiscount(lopsided([1, 1, 1], [4, 4, 1])))
      .toEqual({ bundleDiscount: 70, bundleName: '2 מארזי נושא אחד' }));

  it('prefers the trilogy bundle when it is worth more', () =>
    expect(computeBundleDiscount(lopsided([1, 1, 1], [4, 1, 1])))
      .toEqual({ bundleDiscount: 45, bundleName: 'מארז החוקרים הצעירים' }));

  it('never counts a product twice, in a host bundle and a topic set', () =>
    expect(computeBundleDiscount(cart(1, 4)).bundleName).toBe('מארז בית מארח'));
});

describe('computeBundleDiscount on extreme carts', () => {
  // Checkout puts no cap on quantity, so pricing must not loop over it.
  it('prices a billion of everything at once', () => {
    const started = performance.now();
    expect(computeBundleDiscount(cart(1e9, 4e9)).bundleDiscount).toBe(205e9);
    expect(computeBundleDiscount(lopsided([1e9, 1, 1], [4e9, 1, 1])).bundleDiscount).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(50);
  });

  // orders.bundle_name is varchar(100): a longer name fails the checkout insert.
  it('keeps the longest mixed name within 100 characters', () => {
    let longest = '';
    for (const b of [1, 2, 99, 997, 998, 999]) {
      for (const w of [0, 1, 2, 3, 4, 7, 11, 99, 399, 403, 407, 999]) {
        for (const extra of [0, 1, 5, 99, 999]) {
          const name = computeBundleDiscount(
            lopsided([b + extra, b + extra, b], [w + 4 * extra, w + 4 * extra, w])
          ).bundleName ?? '';
          if (name.length > longest.length) longest = name;
        }
      }
    }
    expect(longest.length).toBeGreaterThan(60);
    expect(longest.length).toBeLessThanOrEqual(100);
  });
});

// The counts multiply the tier discounts, so a junk quantity from a
// hand-edited localStorage cart must not reach the arithmetic.
describe('computeBundleDiscount ignores junk quantities', () => {
  const withQuantity = (quantity: unknown) =>
    BOOKS.map((productId) => ({ productId, quantity: quantity as number }));

  it('never returns NaN for a non-numeric quantity', () =>
    expect(computeBundleDiscount(withQuantity(NaN)))
      .toEqual({ bundleDiscount: 0, bundleName: null }));

  it('never returns NaN for a missing quantity', () =>
    expect(computeBundleDiscount(withQuantity(undefined)))
      .toEqual({ bundleDiscount: 0, bundleName: null }));

  it('never returns a negative discount for a negative quantity', () => {
    const result = computeBundleDiscount([
      ...BOOKS.map((productId) => ({ productId, quantity: 1 })),
      { productId: 'ai-workbook', quantity: -1 },
      { productId: 'encryption-workbook', quantity: 1 },
      { productId: 'algorithms-workbook', quantity: 1 },
    ]);
    expect(result).toEqual({ bundleDiscount: 15, bundleName: 'מארז הספרים' });
  });

  it('never returns a fractional discount for a fractional quantity', () =>
    expect(computeBundleDiscount(withQuantity(1.5)))
      .toEqual({ bundleDiscount: 0, bundleName: null }));
});

// The bundle pages add plain products to the cart and let this module price
// them, so a change to `savings` in products.ts that is not mirrored here
// silently overcharges or undercharges every bundle customer.
describe('BUNDLE_TIERS mirrors the advertised bundles', () => {
  it('has the same name, workbook count and savings as products.ts', () => {
    const advertised = [...bundles, hostBundle]
      .sort((a, b) => b.workbookQuantity - a.workbookQuantity)
      .map((b) => ({ name: b.name, workbookSets: b.workbookQuantity, discount: b.savings }));

    expect(BUNDLE_TIERS.map(({ name, workbookSets, discount }) => ({ name, workbookSets, discount })))
      .toEqual(advertised);
  });

  // packBundles charges every tier exactly one complete book set.
  it('every advertised bundle costs exactly one set of the three books', () => {
    for (const b of [...bundles, hostBundle]) {
      expect([...b.bookIds].sort()).toEqual([...BUNDLE_BOOK_IDS].sort());
      if (b.workbookQuantity > 0) {
        expect([...b.workbookIds].sort()).toEqual([...BUNDLE_WORKBOOK_IDS].sort());
      }
    }
  });
});

describe('TOPIC_SET mirrors the advertised one-topic bundle', () => {
  it('has the same name, workbook count and savings as products.ts', () =>
    expect({ name: TOPIC_SET.name, workbooks: TOPIC_SET.workbooks, discount: TOPIC_SET.discount })
      .toEqual({ name: hostTopicBundle.name, workbooks: hostTopicBundle.workbookQuantity, discount: hostTopicBundle.savings }));

  it('lands on the advertised price, on a regular day and in the sale', () => {
    expect(75 + 4 * 30 - TOPIC_SET.discount).toBe(hostTopicBundle.price);
    expect(salePriceOf(75) + 4 * salePriceOf(30) - TOPIC_SET.saleDiscount).toBe(salePriceOf(hostTopicBundle.price));
  });
});

// Reference implementation: exhaustively search every way of carving the cart
// into bundles. The shipped function must never leave money on the table.
function bestPossibleDiscount(bookSets: number, workbookSets: number): number {
  // Prices come from the one source of truth; only the search is independent.
  const tiers = BUNDLE_TIERS.map((t) => ({ b: 1, w: t.workbookSets, d: t.discount }));
  const memo = new Map<string, number>();
  const search = (b: number, w: number): number => {
    const key = `${b},${w}`;
    const seen = memo.get(key);
    if (seen !== undefined) return seen;
    let best = 0;
    for (const t of tiers) {
      if (b >= t.b && w >= t.w) best = Math.max(best, t.d + search(b - t.b, w - t.w));
    }
    memo.set(key, best);
    return best;
  };
  return search(bookSets, workbookSets);
}

describe('computeBundleDiscount is optimal for the customer', () => {
  it('matches an exhaustive search for every quantity up to 12x12', () => {
    const worse: string[] = [];
    for (let b = 0; b <= 12; b++) {
      for (let w = 0; w <= 12; w++) {
        const actual = computeBundleDiscount(cart(b, w)).bundleDiscount;
        const best = bestPossibleDiscount(b, w);
        if (actual !== best) worse.push(`${b} book sets + ${w} workbook sets: got ${actual}, best ${best}`);
      }
    }
    expect(worse).toEqual([]);
  });
});

describe('computeBundleDiscount during the sale', () => {
  it('uses the smaller sale discount for each tier', () => {
    expect(computeBundleDiscount(cart(1, 0), { sale: true }).bundleDiscount).toBe(11);
    expect(computeBundleDiscount(cart(1, 1), { sale: true }).bundleDiscount).toBe(35);
    expect(computeBundleDiscount(cart(1, 2), { sale: true }).bundleDiscount).toBe(67);
  });

  it('keeps the bundle name', () =>
    expect(computeBundleDiscount(cart(1, 1), { sale: true }).bundleName).toBe('מארז החוקרים הצעירים'));

  // Units at their sale prices minus the tier's sale discount must land exactly
  // on 15% off today's bundle price, rounded down.
  it('every tier lands on the advertised sale price of its bundle', () => {
    for (const b of [...bundles, hostBundle]) {
      const units = 3 * salePriceOf(75) + 3 * b.workbookQuantity * salePriceOf(30);
      const tier = BUNDLE_TIERS.find((t) => t.name === b.name)!;
      expect(units - tier.saleDiscount).toBe(salePriceOf(b.price));
    }
  });

  it('still packs optimally for the customer with the sale discounts', () => {
    const tiers = BUNDLE_TIERS.map((t) => ({ w: t.workbookSets, d: t.saleDiscount }));
    const best = (b: number, w: number): number =>
      b === 0 ? 0 : Math.max(...tiers.filter((t) => w >= t.w).map((t) => t.d + best(b - 1, w - t.w)));
    const worse: string[] = [];
    for (let b = 0; b <= 6; b++) {
      for (let w = 0; w <= 6; w++) {
        const actual = computeBundleDiscount(cart(b, w), { sale: true }).bundleDiscount;
        if (actual !== best(b, w)) worse.push(`${b}x${w}: got ${actual}, best ${best(b, w)}`);
      }
    }
    expect(worse).toEqual([]);
  });
});

// Topic sets and trilogy bundles compete for the same products, so check every
// small cart of any shape against a full search, at both price sets.
describe('computeBundleDiscount is optimal for lopsided carts', () => {
  type Stock = readonly [number, number, number];

  const searcher = (sale: boolean) => {
    const price = <T extends { discount: number; saleDiscount: number }>(t: T) => (sale ? t.saleDiscount : t.discount);
    const memo = new Map<string, number>();
    const search = (b: Stock, w: Stock): number => {
      const key = `${b}|${w}`;
      const seen = memo.get(key);
      if (seen !== undefined) return seen;
      let best = 0;
      for (const tier of BUNDLE_TIERS) {
        if (b.every((n) => n >= 1) && w.every((n) => n >= tier.workbookSets)) {
          const left = (n: number) => n - tier.workbookSets;
          best = Math.max(best, price(tier) + search([b[0] - 1, b[1] - 1, b[2] - 1], [left(w[0]), left(w[1]), left(w[2])]));
        }
      }
      for (const t of [0, 1, 2]) {
        if (b[t] >= 1 && w[t] >= TOPIC_SET.workbooks) {
          const take = (s: Stock, n: number) => s.map((q, i) => (i === t ? q - n : q)) as unknown as Stock;
          best = Math.max(best, price(TOPIC_SET) + search(take(b, 1), take(w, TOPIC_SET.workbooks)));
        }
      }
      memo.set(key, best);
      return best;
    };
    return search;
  };

  it.each([['a regular day', false], ['the sale', true]])('matches a full search on %s', (_when, sale) => {
    const search = searcher(sale);
    const books: Stock[] = [];
    for (let a = 0; a <= 3; a++) for (let b = 0; b <= 3; b++) for (let c = 0; c <= 3; c++) books.push([a, b, c]);
    const counts = [0, 1, 2, 3, 4, 5, 6, 8, 9, 12];
    const wrong: string[] = [];
    for (const b of books) {
      for (const x of counts) for (const y of counts) for (const z of counts) {
        const actual = computeBundleDiscount(lopsided([...b], [x, y, z]), { sale }).bundleDiscount;
        const best = search(b, [x, y, z]);
        if (actual !== best) wrong.push(`books ${b}, workbooks ${x},${y},${z}: got ${actual}, best ${best}`);
      }
    }
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  // Carts holding more than one host bundle, with uneven leftovers around them.
  it.each([['a regular day', false], ['the sale', true]])('matches a full search on bigger carts on %s', (_when, sale) => {
    const search = searcher(sale);
    const books: Stock[] = [[2, 2, 2], [2, 3, 5], [3, 3, 3], [4, 2, 3], [5, 5, 4], [6, 2, 2]];
    const counts = [4, 7, 8, 9, 11, 13, 16];
    const wrong: string[] = [];
    for (const b of books) {
      for (const x of counts) for (const y of counts) for (const z of counts) {
        const actual = computeBundleDiscount(lopsided([...b], [x, y, z]), { sale }).bundleDiscount;
        const best = search(b, [x, y, z]);
        if (actual !== best) wrong.push(`books ${b}, workbooks ${x},${y},${z}: got ${actual}, best ${best}`);
      }
    }
    expect(wrong.slice(0, 10)).toEqual([]);
  });
});

const riddles = (first: number, second = first) =>
  [first, second].map((quantity, i) => ({ productId: RIDDLES_BOOK_IDS[i], quantity })).filter((i) => i.quantity > 0);

describe('computeBundleDiscount with the riddles books', () => {
  it('gives nothing for one title alone, whatever the quantity', () => {
    for (const [b, w] of [[0, 0], [1, 0], [1, 1], [2, 2]]) {
      const without = computeBundleDiscount(cart(b, w));
      expect(computeBundleDiscount([...cart(b, w), ...riddles(3, 0)])).toEqual(without);
      expect(computeBundleDiscount([...cart(b, w), ...riddles(0, 3)])).toEqual(without);
    }
  });

  it('gives the set for one of each', () =>
    expect(computeBundleDiscount(riddles(1))).toEqual({ bundleDiscount: 29, bundleName: 'מארז חידות' }));

  it('groups several sets under a plural name', () =>
    expect(computeBundleDiscount(riddles(2, 3))).toEqual({ bundleDiscount: 58, bundleName: '2 מארזי חידות' }));

  it('turns a researchers bundle and a set into the library', () =>
    expect(computeBundleDiscount([...cart(1, 1), ...riddles(1)]))
      .toEqual({ bundleDiscount: LIBRARY.discount, bundleName: LIBRARY.name }));

  // Experts and a set (114) hold the library's products and are worth more.
  it('keeps a richer trilogy bundle beside the set', () =>
    expect(computeBundleDiscount([...cart(1, 2), ...riddles(1)]))
      .toEqual({ bundleDiscount: 85 + 29, bundleName: 'מארז המומחים + מארז חידות' }));

  it('mirrors the advertised bundles', () => {
    for (const [mirror, bundle] of [[RIDDLES_PAIR, riddlesBundle], [LIBRARY, libraryBundle]] as const) {
      expect(mirror.name).toBe(bundle.name);
      expect(mirror.discount).toBe(bundle.savings);
      const units = [...bundle.bookIds, ...bundle.workbookIds].map((id) => getProductById(id)!.price);
      expect(units.reduce((sum, p) => sum + p, 0) - mirror.discount).toBe(bundle.price);
      expect(units.reduce((sum, p) => sum + salePriceOf(p), 0) - mirror.saleDiscount).toBe(bundle.salePrice);
    }
  });

  it.each([['a regular day', false], ['the sale', true]])('matches a full search on %s', (_when, sale) => {
    const price = (t: { discount: number; saleDiscount: number }) => (sale ? t.saleDiscount : t.discount);
    const memo = new Map<string, number>();
    const search = (b: number[], w: number[], pairs: number): number => {
      const key = `${b}|${w}|${pairs}`;
      const seen = memo.get(key);
      if (seen !== undefined) return seen;
      let best = pairs > 0 ? price(RIDDLES_PAIR) + search(b, w, pairs - 1) : 0;
      const minus = (s: number[], n: number) => s.map((q) => q - n);
      if (b.every((n) => n >= 1)) {
        for (const tier of BUNDLE_TIERS) {
          if (w.every((n) => n >= tier.workbookSets))
            best = Math.max(best, price(tier) + search(minus(b, 1), minus(w, tier.workbookSets), pairs));
        }
        if (pairs > 0 && w.every((n) => n >= 1))
          best = Math.max(best, price(LIBRARY) + search(minus(b, 1), minus(w, 1), pairs - 1));
      }
      for (const t of [0, 1, 2]) {
        if (b[t] >= 1 && w[t] >= TOPIC_SET.workbooks) {
          const take = (s: number[], n: number) => s.map((q, i) => (i === t ? q - n : q));
          best = Math.max(best, price(TOPIC_SET) + search(take(b, 1), take(w, TOPIC_SET.workbooks), pairs));
        }
      }
      memo.set(key, best);
      return best;
    };
    const books = [[1, 0, 0], [1, 1, 1], [2, 1, 1], [2, 2, 2], [3, 1, 2], [3, 3, 3], [4, 4, 4], [5, 4, 4]];
    const counts = [0, 1, 2, 4, 5, 8, 9];
    const wrong: string[] = [];
    for (const pairs of [1, 2, 5]) for (const b of books) {
      for (const x of counts) for (const y of counts) for (const z of counts) {
        const actual = computeBundleDiscount([...lopsided(b, [x, y, z]), ...riddles(pairs)], { sale }).bundleDiscount;
        const best = search(b, [x, y, z], pairs);
        if (actual !== best) wrong.push(`books ${b}, workbooks ${x},${y},${z}, sets ${pairs}: got ${actual}, best ${best}`);
      }
    }
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  // orders.bundle_name is varchar(100).
  it('keeps every mixed name within 100 characters', () => {
    let longest = '';
    for (const b of [1, 2, 4, 99, 999]) for (const w of [0, 1, 3, 7, 399, 403, 999]) for (const extra of [0, 1, 999]) for (const pairs of [1, 2, 99, 999]) {
      const items = [...lopsided([b + extra, b, b], [w + 4 * extra, w, w]), ...riddles(pairs)];
      const name = computeBundleDiscount(items).bundleName ?? '';
      if (name.length > longest.length) longest = name;
    }
    expect(longest.length).toBeLessThanOrEqual(100);
  });

  it('prices a billion sets at once', () =>
    expect(computeBundleDiscount([...cart(1e9, 1e9), ...riddles(1e9)]).bundleDiscount).toBeGreaterThan(0));
});
