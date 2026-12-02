export interface BundleItem {
  productId: string;
  quantity: number;
}

export interface BundleResult {
  bundleDiscount: number;
  bundleName: string | null;
}

export const BUNDLE_BOOK_IDS = ['ai-book', 'encryption-book', 'algorithms-book'];
export const BUNDLE_WORKBOOK_IDS = ['ai-workbook', 'encryption-workbook', 'algorithms-workbook'];

// Mirrors the bundles in lib/products.ts: same names, same `savings`. The
// bundle pages add plain products to the cart and rely on this function for
// the price, so the two must not drift apart - bundle-discount.test.ts fails
// if they do. Ordered richest first, which is also the order the tiers are
// named in. saleDiscount applies on top of the sale's unit prices and lands each
// tier on 15% off its regular bundle price, rounded down; a test checks that too.
export const BUNDLE_TIERS = [
  { name: 'מארז בית מארח', plural: 'מארזי בית מארח', workbookSets: 4, discount: 205, saleDiscount: 166 },
  { name: 'מארז המומחים', plural: 'מארזי מומחים', workbookSets: 2, discount: 85, saleDiscount: 67 },
  { name: 'מארז החוקרים הצעירים', plural: 'מארזי חוקרים צעירים', workbookSets: 1, discount: 45, saleDiscount: 35 },
  { name: 'מארז הספרים', plural: 'מארזי ספרים', workbookSets: 0, discount: 15, saleDiscount: 11 },
] as const;

// The host bundle for one topic: a book and four of its own workbooks. Its name
// is short because every bundle in an order shares one varchar(100) column.
export const TOPIC_SET = {
  name: 'מארז נושא אחד',
  plural: 'מארזי נושא אחד',
  workbooks: 4,
  discount: 35,
  saleDiscount: 27,
} as const;

interface Split {
  // How many of each tier, in BUNDLE_TIERS order.
  tiers: number[];
  topicSets: number;
  discount: number;
}

// Books and workbooks per topic, in the order of the id lists above.
type Stock = readonly number[];

const less = (stock: Stock, each: number): number[] => stock.map((n) => n - each);

// What is left once the host, expert and researcher bundles are taken: topic
// sets first, then whole sets of plain books. A topic set is worth more than the
// books bundle it could break up.
function splitRest(taken: number[], books: Stock, workbooks: Stock, sale: boolean): Split {
  const perTopic = books.map((n, t) => Math.min(n, Math.floor(workbooks[t] / TOPIC_SET.workbooks)));
  const topicSets = perTopic.reduce((sum, n) => sum + n, 0);
  const plainSets = Math.min(...books.map((n, t) => n - perTopic[t]));
  const tiers = [...taken, plainSets];
  const value = (it: { discount: number; saleDiscount: number }) => (sale ? it.saleDiscount : it.discount);
  const discount =
    tiers.reduce((sum, count, i) => sum + count * value(BUNDLE_TIERS[i]), 0) + topicSets * value(TOPIC_SET);
  return { tiers, topicSets, discount };
}

// The split worth the most to the customer. The host bundle beats anything else
// its products could make, so take every one the cart allows. That leaves either
// no complete set of books or at most three complete sets of workbooks, so only
// a few ways to place expert and researcher bundles remain, whatever the
// quantities; try them all. bundle-discount.test.ts checks the result against an
// exhaustive search.
function bestSplit(books: Stock, workbooks: Stock, sale: boolean): Split {
  const hosts = Math.min(Math.min(...books), Math.floor(Math.min(...workbooks) / BUNDLE_TIERS[0].workbookSets));
  const restBooks = less(books, hosts);
  const restWorkbooks = less(workbooks, hosts * BUNDLE_TIERS[0].workbookSets);
  const bookSets = Math.min(...restBooks);
  const workbookSets = Math.min(...restWorkbooks);

  let best = splitRest([hosts, 0, 0], restBooks, restWorkbooks, sale);
  for (let experts = Math.min(bookSets, Math.floor(workbookSets / 2)); experts >= 0; experts--) {
    for (let researchers = Math.min(bookSets - experts, workbookSets - 2 * experts); researchers >= 0; researchers--) {
      const split = splitRest(
        [hosts, experts, researchers],
        less(restBooks, experts + researchers),
        less(restWorkbooks, 2 * experts + researchers),
        sale
      );
      if (split.discount > best.discount) best = split;
    }
  }
  return best;
}

// "הנחת מארז המומחים", "הנחת 2 מארזי ספרים",
// "הנחת מארז המומחים + מארז החוקרים הצעירים".
function describeBundles({ tiers, topicSets }: Split): string | null {
  const counted = [
    ...tiers.map((count, i) => ({ count, ...BUNDLE_TIERS[i] })),
    { count: topicSets, name: TOPIC_SET.name, plural: TOPIC_SET.plural },
  ].filter(({ count }) => count > 0);
  if (counted.length === 0) return null;
  return counted.map(({ count, name, plural }) => (count === 1 ? name : `${count} ${plural}`)).join(' + ');
}

export function computeBundleDiscount(items: BundleItem[], { sale = false }: { sale?: boolean } = {}): BundleResult {
  // Sum the cart once, ignoring anything that is not a whole positive
  // quantity. The counts below multiply the tier discounts, so a NaN,
  // fractional or negative quantity - a hand-edited localStorage cart is the
  // realistic source - would otherwise leak straight into the price.
  const totals = new Map<string, number>();
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) continue;
    totals.set(item.productId, (totals.get(item.productId) ?? 0) + item.quantity);
  }
  const qty = (id: string) => totals.get(id) ?? 0;

  // A trilogy bundle needs one of each title, so the scarcest title caps the
  // complete sets in the cart; a topic set needs only its own titles.
  const split = bestSplit(BUNDLE_BOOK_IDS.map(qty), BUNDLE_WORKBOOK_IDS.map(qty), sale);
  return { bundleDiscount: split.discount, bundleName: describeBundles(split) };
}
