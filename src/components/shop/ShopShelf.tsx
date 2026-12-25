'use client';

import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ShoppingCart } from 'lucide-react';
import { useCart } from '@/components/CartProvider';
import { TrackItemList } from '@/components/tracking/TrackItemList';
import { bundleProducts } from '@/lib/bundle-contents';
import { DEFAULT_BUNDLE_INDEX } from '@/lib/bundle-selection';
import {
  bundles,
  hostBundle,
  hostTopicBundle,
  libraryBundle,
  productHref,
  riddlesBook,
  riddlesBook2,
  riddlesBundle,
} from '@/lib/products';
import { bundlePrices, pairPrices, productPrices, type ShownPrice } from '@/lib/shelf-prices';
import { BundleCollage } from './BundleCollage';
import { PriceNow, ShelfPrice } from './ShelfPrice';
import { TOPICS, TOPIC_ORDER, type Topic } from './topics';

// The homepage shelf: the bundle of every book, the two trilogy bundles, the
// second riddles book alone and in a set, then the three book-and-workbook pairs
// and the first riddles book. Product first: big covers
// standing on the page with no frame or panel behind them, then the name, what is
// inside and the price in plain text, and one button. Up to laptop width every
// product is the same square card, two to a row, with the bundles as collages.
// From there the shelf runs four columns: each bundle's covers span two, while
// its text and button keep to one, so every button sits on the same column lines
// as the cards below it and under its own covers.

const BADGE_TONE = {
  pink: 'bg-pink-500 text-white',
  ink: 'bg-[#545454] text-white',
  sun: 'bg-yellow-300 text-[#3a3a3a] ring-2 ring-inset ring-[#545454]',
} as const;

const COVER_SHADOW = 'object-contain drop-shadow-[3px_6px_8px_rgba(0,0,0,0.25)]';

interface ShelfCardProps {
  name: string;
  // Left out for a product with no page of its own.
  href?: string;
  line: string;
  prices: ShownPrice[];
  media: ReactNode;
  onAdd: () => void;
  badge?: { text: string; tone: keyof typeof BADGE_TONE };
  extra?: ReactNode;
  // Two of the four columns on a laptop.
  wide?: boolean;
  // Both columns below that too.
  full?: boolean;
}

function ShelfCard({ name, href, line, prices, media, onAdd, badge, extra, wide = false, full = false }: ShelfCardProps) {
  const picture = (
    <div className="absolute inset-0 p-[3%] transition-transform duration-300 ease-out group-hover:scale-[1.04] motion-reduce:transition-none">
      {media}
    </div>
  );
  const frame = `relative block ${full ? 'aspect-[9/4.4]' : 'aspect-square'} ${wide ? 'lg:aspect-[9/4]' : ''}`;

  return (
    <li className={`${full ? 'col-span-2' : ''} ${wide ? 'lg:col-span-2' : ''}`}>
      <article className="group flex h-full flex-col">
        {href ? (
          <Link href={href} tabIndex={-1} aria-hidden="true" className={frame}>
            {picture}
          </Link>
        ) : (
          <div aria-hidden="true" className={frame}>
            {picture}
          </div>
        )}

        <div className={`mt-3 flex flex-1 flex-col ${wide ? 'lg:w-[calc(50%-1rem)]' : ''}`}>
          <div className="flex flex-col items-start gap-1 pb-3">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 lg:flex-col lg:items-start">
              <h3 className="text-base font-bold leading-snug text-[#545454]">
                {href ? (
                  <Link href={href} className="hover:text-pink-600 focus-visible:text-pink-600">
                    {name}
                  </Link>
                ) : (
                  name
                )}
              </h3>
              {badge && (
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold lg:order-first ${BADGE_TONE[badge.tone]}`}>
                  {badge.text}
                </span>
              )}
            </div>
            <p className="text-sm text-gray-600">{line}</p>
            <ShelfPrice prices={prices} />
            {extra && <p className="text-sm text-gray-600">{extra}</p>}
          </div>
          <button
            type="button"
            onClick={onAdd}
            className="btn-retro mt-auto flex w-full items-center justify-center gap-2 rounded-xl border-2 border-[#545454] bg-pink-500 py-2.5 text-sm font-black text-white hover:bg-pink-600 sm:py-3 sm:text-base"
          >
            <ShoppingCart className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            <span>
              הוספה לסל<span className="sr-only">: {name}</span>
            </span>
          </button>
        </div>
      </article>
    </li>
  );
}

// The wide bundle picture: the three covers side by side with the middle one in
// front. Sized by the card's width, so the three always fit.
const FAN: Record<Topic, string> = {
  ai: 'relative w-[37%] shrink-0 -translate-x-[22%]',
  encryption: 'relative z-10 w-[44%] shrink-0',
  algorithms: 'relative w-[37%] shrink-0 translate-x-[22%]',
};

// The picture link is hidden from screen readers (the name below links to the
// same page), so the pictures carry no text of their own.
function BundleMedia({ workbooksPerTopic }: { workbooksPerTopic: number }) {
  return (
    <>
      <div className="lg:hidden">
        <BundleCollage workbooksPerTopic={workbooksPerTopic} label="" sizes="28vw" />
      </div>
      <div className="hidden h-full items-center justify-center lg:flex">
        {TOPIC_ORDER.map((topic) => (
          <div key={topic} className={`aspect-square ${FAN[topic]}`}>
            <Image src={TOPICS[topic].book.image} alt="" fill sizes="(max-width: 1280px) 22vw, 270px" className={COVER_SHADOW} />
          </div>
        ))}
      </div>
    </>
  );
}

function CoverMedia({ src }: { src: string }) {
  return (
    <div className="relative h-full w-full">
      <Image src={src} alt="" fill sizes="(max-width: 1024px) 45vw, 280px" className={COVER_SHADOW} />
    </div>
  );
}

const RIDDLES_COVER = 'rounded-sm drop-shadow-[3px_6px_8px_rgba(0,0,0,0.28)]';

// The trilogy collage with the two riddles books beside it.
function LibraryMedia() {
  return (
    <div className="relative h-full" dir="ltr">
      <div className="absolute inset-y-0 left-0 aspect-square">
        <BundleCollage workbooksPerTopic={1} label="" sizes="(max-width: 1024px) 26vw, 160px" />
      </div>
      <div className="absolute inset-y-[4%] left-[46%] flex items-center">
        <Image src={riddlesBook.image} alt="" width={1149} height={1600} sizes="220px" className={`h-[92%] w-auto -rotate-3 ${RIDDLES_COVER}`} />
      </div>
      <div className="absolute bottom-0 left-[69%] top-[8%] flex items-center">
        <Image src={riddlesBook2.image} alt="" width={1149} height={1558} sizes="220px" className={`h-[94%] w-auto rotate-3 ${RIDDLES_COVER}`} />
      </div>
    </div>
  );
}

function RiddlesSetMedia() {
  return (
    <div className="relative h-full w-full">
      <Image src={riddlesBook.image} alt="" width={1149} height={1600} sizes="(max-width: 1024px) 24vw, 150px" className={`absolute right-[4%] top-0 h-auto w-[52%] rotate-3 ${RIDDLES_COVER}`} />
      <Image src={riddlesBook2.image} alt="" width={1149} height={1558} sizes="(max-width: 1024px) 24vw, 150px" className={`absolute bottom-0 left-[4%] h-auto w-[52%] -rotate-3 ${RIDDLES_COVER}`} />
    </div>
  );
}

// What marks every offer with the second riddles book until it is out: its badge
// names the price, so the sale's own tag stays off.
const PREORDER_MONTH = riddlesBook2.preorder?.shipsBy.split(' ')[0];
const PREORDER_BADGE = PREORDER_MONTH ? ({ text: 'רכישה מוקדמת', tone: 'sun' } as const) : undefined;
const preorderPrices = (prices: ShownPrice[]) => (PREORDER_MONTH ? prices.map((price) => ({ ...price, tag: null })) : prices);

const PAIR_ORDER: Topic[] = ['encryption', 'ai', 'algorithms'];

// The shelf's catalog products in on-page order, for view_item_list.
const SHELF_PRODUCT_IDS = [
  ...PAIR_ORDER.flatMap((topic) => [TOPICS[topic].book.id, TOPICS[topic].workbook.id]),
  riddlesBook2.id,
  riddlesBook.id,
];

const RESEARCHERS = bundles[DEFAULT_BUNDLE_INDEX];

export function ShopShelf() {
  const { addItem, addItems } = useCart();

  return (
    <section id="books" aria-labelledby="shelf-heading" className="container mx-auto px-4 py-16 sm:px-6 md:py-20">
      <TrackItemList listId="books" listName="ספרי KidCode" productIds={SHELF_PRODUCT_IDS} />
      <h2 id="shelf-heading" className="mb-10 text-balance text-center text-4xl font-black text-[#545454] md:mb-14">
        ארגז הכלים לילדי העתיד
      </h2>

      <ul className="grid grid-cols-2 gap-x-4 gap-y-12 sm:gap-x-6 lg:grid-cols-4 lg:gap-x-8 lg:gap-y-16">
        <ShelfCard
          wide
          full
          name={libraryBundle.name}
          line="כל הספרים: 3 ספרי מדעי המחשב + 3 חוברות + 2 ספרי חידה!"
          prices={preorderPrices(bundlePrices(libraryBundle))}
          extra={PREORDER_MONTH && `יוצא במשלוח אחד במהלך ${PREORDER_MONTH}`}
          badge={PREORDER_BADGE}
          media={<LibraryMedia />}
          onAdd={() => addItems(bundleProducts(libraryBundle))}
        />
        <ShelfCard
          wide
          name={RESEARCHERS.name}
          href="/bundle"
          line="3 ספרים + 3 חוברות פעילות"
          prices={bundlePrices(RESEARCHERS)}
          badge={{ text: 'הכי נמכר', tone: 'pink' }}
          media={<BundleMedia workbooksPerTopic={RESEARCHERS.workbookQuantity} />}
          onAdd={() => addItems(bundleProducts(RESEARCHERS))}
        />
        <ShelfCard
          wide
          name={hostBundle.name}
          href="/bundle/host"
          line="3 ספרים + 12 חוברות פעילות"
          prices={bundlePrices(hostBundle)}
          extra={
            <>
              או <PriceNow prices={bundlePrices(hostTopicBundle)} /> לנושא אחד
            </>
          }
          badge={{ text: 'לעבודה בקבוצה', tone: 'ink' }}
          media={<BundleMedia workbooksPerTopic={hostBundle.workbookQuantity} />}
          onAdd={() => addItems(bundleProducts(hostBundle))}
        />
        <ShelfCard
          name={riddlesBundle.name}
          href={productHref(riddlesBook2)}
          line="חידה! 1 + חידה! 2"
          prices={preorderPrices(bundlePrices(riddlesBundle))}
          extra={PREORDER_MONTH && `יוצא במשלוח אחד במהלך ${PREORDER_MONTH}`}
          badge={PREORDER_BADGE}
          media={<RiddlesSetMedia />}
          onAdd={() => addItems(bundleProducts(riddlesBundle))}
        />
        <ShelfCard
          name={riddlesBook2.name}
          href={productHref(riddlesBook2)}
          line="הספר השני בסדרה"
          prices={preorderPrices(productPrices(riddlesBook2))}
          extra={PREORDER_MONTH && `יוצא במהלך ${PREORDER_MONTH}`}
          badge={PREORDER_BADGE}
          media={<CoverMedia src={riddlesBook2.image} />}
          onAdd={() => addItem(riddlesBook2)}
        />
        {PAIR_ORDER.map((topic) => {
          const { book, workbook } = TOPICS[topic];
          return (
            <ShelfCard
              key={topic}
              name={book.name}
              href={productHref(book)}
              line="ספר + חוברת פעילויות"
              prices={pairPrices(book, workbook)}
              media={<CoverMedia src={book.image} />}
              onAdd={() => {
                addItem(book);
                addItem(workbook);
              }}
            />
          );
        })}
        <ShelfCard
          name={riddlesBook.name}
          href={productHref(riddlesBook)}
          line="ספר חידות לכל המשפחה"
          prices={productPrices(riddlesBook)}
          media={<CoverMedia src={riddlesBook.image} />}
          onAdd={() => addItem(riddlesBook)}
        />
      </ul>
    </section>
  );
}
