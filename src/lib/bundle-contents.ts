import type { Product } from '@/types';
import { BUNDLE_BOOK_IDS, BUNDLE_WORKBOOK_IDS } from './bundle-discount';
import { getProductById, hostTopicBundle } from './products';

// What a bundle's button adds to the cart: plain products, one entry per unit.
// The cart prices them as a bundle by itself (lib/bundle-discount.ts).

interface Bundle {
  bookIds: string[];
  workbookIds: string[];
  workbookQuantity: number;
}

const listed = (ids: string[]): Product[] => ids.flatMap((id) => getProductById(id) ?? []);

const copies = (product: Product, count: number): Product[] => Array.from({ length: count }, () => product);

export function bundleProducts({ bookIds, workbookIds, workbookQuantity }: Bundle): Product[] {
  return [...listed(bookIds), ...listed(workbookIds).flatMap((workbook) => copies(workbook, workbookQuantity))];
}

// The workbook that goes with a trilogy book; none for a book outside it.
export function workbookFor(bookId: string): Product | undefined {
  const topic = BUNDLE_BOOK_IDS.indexOf(bookId);
  return topic === -1 ? undefined : getProductById(BUNDLE_WORKBOOK_IDS[topic]);
}

// The host bundle for one topic.
export function topicSetProducts(bookId: string): Product[] {
  const book = getProductById(bookId);
  const workbook = workbookFor(bookId);
  return book && workbook ? [book, ...copies(workbook, hostTopicBundle.workbookQuantity)] : [];
}
