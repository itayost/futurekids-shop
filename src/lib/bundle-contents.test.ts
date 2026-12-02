import { describe, it, expect } from 'vitest';
import { bundleProducts, topicSetProducts } from './bundle-contents';
import { bundles, hostBundle } from './products';

// How many of each product an add-to-cart puts in.
const counts = (products: { id: string }[]) =>
  products.reduce<Record<string, number>>((acc, { id }) => ({ ...acc, [id]: (acc[id] ?? 0) + 1 }), {});

const BOOKS = { 'ai-book': 1, 'encryption-book': 1, 'algorithms-book': 1 };
const workbooks = (n: number) => ({ 'ai-workbook': n, 'encryption-workbook': n, 'algorithms-workbook': n });

describe('bundleProducts', () => {
  it('is the three books alone for the books bundle', () =>
    expect(counts(bundleProducts(bundles[0]))).toEqual(BOOKS));

  it.each([
    ['researchers', bundles[1], 1],
    ['experts', bundles[2], 2],
    ['host', hostBundle, 4],
  ])('is the three books and the workbooks of the %s bundle', (_name, bundle, each) =>
    expect(counts(bundleProducts(bundle))).toEqual({ ...BOOKS, ...workbooks(each) }));
});

describe('topicSetProducts', () => {
  it.each([
    ['ai-book', 'ai-workbook'],
    ['encryption-book', 'encryption-workbook'],
    ['algorithms-book', 'algorithms-workbook'],
  ])('is the %s and four of its own workbooks', (book, workbook) =>
    expect(counts(topicSetProducts(book))).toEqual({ [book]: 1, [workbook]: 4 }));

  it('is empty for a book with no workbook', () => expect(topicSetProducts('riddles-book-1')).toEqual([]));
});
