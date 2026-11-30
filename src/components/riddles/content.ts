import { riddlesBook } from '@/lib/products';
import { discountedPrice } from '@/lib/promo';
import { priceVariants } from '@/lib/price-variants';
import { SALE, salePriceOf } from '@/lib/sale';

// Everything the landing page states about price and timing comes from the
// catalog entry, its promo and the sitewide sale, so the page and the cart can
// never disagree. The pages are prerendered with every price the book can have
// (launch price, sale, list price) and the head clock shows the one in force
// (see lib/price-variants.ts and lib/price-clock.ts).
export const book = riddlesBook;
export const promo = riddlesBook.promo ?? null;
export const promoPrice = promo ? discountedPrice(riddlesBook.price, promo.percent) : riddlesBook.price;
export const prices = priceVariants(riddlesBook);
export const NO_COUPONS_NOTE = 'לא ניתן לשלב עם קופונים';

// When the reduced price stops: the launch price runs straight into the sale at
// the same price, so it holds until the sale ends too.
const saleCarriesOn =
  promo !== null &&
  !riddlesBook.excludeFromSale &&
  salePriceOf(riddlesBook.price) === promoPrice &&
  SALE.startsAt <= promo.endsAt &&
  SALE.endsAt > promo.endsAt;
export const promoPriceEndsAt = promo ? (saleCarriesOn ? SALE.endsAt : promo.endsAt) : null;

// "נובמבר 2026" -> { month: 'נובמבר', year: '2026' }. Null once the book is
// released and its catalog entry drops `preorder`.
export const shipsBy = riddlesBook.preorder?.shipsBy ?? null;
export const [shipMonth = null, shipYear = null] = shipsBy?.split(' ') ?? [];

export interface RiddlePage {
  src: string;
  title: string;
  alt: string;
}

export const galleryPages: RiddlePage[] = [
  { src: '/riddles/pages/words-hidden-word.jpg', title: 'מילה מסתתרת', alt: 'עמוד מהספר: חידת מילה מסתתרת, ממשחקי המילים' },
  { src: '/riddles/pages/cipher-spy-notes.jpg', title: 'סודות הריגול', alt: 'עמוד מהספר: פתקי ריגול מוצפנים, מפרק ההצפנה' },
  { src: '/riddles/pages/numbers-vertical-sum.jpg', title: 'תרגיל מאונך', alt: 'עמוד מהספר: תרגילי חשבון מאונכים עם סמלים, מפרק המספרים והתבניות' },
  { src: '/riddles/pages/words-combinations.jpg', title: 'צירופי מילים', alt: 'עמוד מהספר: חידת צירופי מילים, ממשחקי המילים' },
  { src: '/riddles/pages/cipher-code-crossword.jpg', title: 'תשבץ קוד', alt: 'עמוד מהספר: תשבץ שבו כל אות מוחלפת במספר, מפרק ההצפנה' },
  { src: '/riddles/pages/numbers-noahs-ark.jpg', title: 'תיבת נח', alt: 'עמוד מהספר: חידת היגיון על חיות בתיבת נח, מפרק המספרים והתבניות' },
  { src: '/riddles/pages/words-he-and-she.jpg', title: 'הוא והיא', alt: 'עמוד מהספר: חידת זכר ונקבה, ממשחקי המילים' },
  { src: '/riddles/pages/cipher-whats-in-the-picture.jpg', title: 'מה בתמונה?', alt: 'עמוד מהספר: רמזים שמתחבאים בתוך איור, מפרק ההצפנה' },
];
