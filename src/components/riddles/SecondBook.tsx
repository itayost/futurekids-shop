'use client';

import type { ReactNode } from 'react';
import Image from 'next/image';
import { ShoppingCart, Truck } from 'lucide-react';
import { useCart } from '@/components/CartProvider';
import { bundleProducts } from '@/lib/bundle-contents';
import { riddlesBundle } from '@/lib/products';
import { bundlePrices, productPrices, type ShownPrice } from '@/lib/shelf-prices';
import { PreorderTape } from './PreorderTape';
import { book2, shipMonth2 } from './content';
import styles from './riddles.module.css';

const BOOK_PRICES = productPrices(book2);
const SET_PRICES = bundlePrices(riddlesBundle);

// The second book and the two-book set, under the first book's hero. Everything
// about the pre-order goes away once the catalog entry drops `preorder`.
export function SecondBook() {
  const { addItem, addItems } = useCart();

  return (
    <section
      id="riddles-2"
      className="scroll-mt-24 overflow-hidden border-b-4 border-(--r-ink) bg-(--r-green-soft)"
      aria-labelledby="riddles-2-title"
    >
      {shipMonth2 && <PreorderTape text={`${book2.name} ברכישה מוקדמת · הספר יגיע במהלך ${shipMonth2}`} />}
      <div className="container mx-auto grid items-center gap-8 px-4 py-10 md:grid-cols-[auto_1fr] md:gap-14 md:px-6 md:py-14">
        <Image
          src={book2.image}
          alt="כריכת הספר חידה! 2"
          width={1149}
          height={1558}
          sizes="(max-width: 767px) 190px, 320px"
          className="mx-auto h-auto w-[190px] rotate-3 rounded-md border-4 border-(--r-ink) shadow-[8px_8px_0_0_var(--r-ink)] md:w-[320px] md:rounded-lg md:border-[5px] md:shadow-[12px_12px_0_0_var(--r-ink)]"
        />
        <div className="min-w-0">
          <h2
            id="riddles-2-title"
            className="text-balance text-[34px] font-black leading-tight tracking-[-0.02em] text-(--r-ink-strong) md:text-[52px]"
          >
            {shipMonth2 ? 'הספר השני כבר בדרך' : 'הספר השני כאן'}
          </h2>
          <p className="mt-2 max-w-[52ch] text-lg text-(--r-ink-strong) md:text-xl">
            שעשועי לשון, חידות היגיון וראייה מרחבית. מגיל 7, וגם למבוגרים.
            {shipMonth2 && ` הספר ברכישה מוקדמת, ויגיע במהלך ${shipMonth2}.`}
          </p>
          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <Offer name={book2.name} prices={BOOK_PRICES} onAdd={() => addItem(book2)} />
            <Offer name={`${riddlesBundle.name}: 1 + 2`} prices={SET_PRICES} onAdd={() => addItems(bundleProducts(riddlesBundle))} />
          </div>
          {shipMonth2 && (
            <p className="mt-5 flex items-center gap-3 rounded-xl border-2 border-dashed border-(--r-ink) px-4 py-3 font-bold leading-snug text-(--r-ink-strong)">
              <Truck className="size-6 shrink-0 text-(--r-navy)" strokeWidth={2.5} aria-hidden="true" />
              <span className="text-balance">
                כל ההזמנה יוצאת יחד, במשלוח אחד, במהלך {shipMonth2}. גם ספרים שכבר במלאי.
              </span>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

interface OfferProps {
  name: ReactNode;
  prices: ShownPrice[];
  onAdd: () => void;
}

function Offer({ name, prices, onAdd }: OfferProps) {
  return (
    <div className="flex flex-col rounded-[18px] border-4 border-(--r-ink) bg-(--r-paper) p-5 shadow-[6px_6px_0_0_var(--r-ink)]">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xl font-black text-(--r-ink-strong)">{name}</h3>
        {shipMonth2 && (
          <span className="whitespace-nowrap rounded-md border-2 border-(--r-ink) bg-(--r-red) px-1.5 py-0.5 text-xs font-black text-white md:text-[13px]">
            רכישה מוקדמת
          </span>
        )}
      </div>
      <div className="mb-4 mt-3">
        {prices.map((price) => (
          <p key={price.key} className={`${price.className} flex items-baseline gap-3`}>
            <span className="text-[44px] font-black leading-none tabular-nums text-(--r-ink-strong)">
              <span className="text-[0.5em]">₪</span>
              {price.now}
            </span>
            {price.was && (
              <s className="text-xl font-bold tabular-nums text-[#6b6b6b] decoration-(--r-red) decoration-[3px]">
                <span className="sr-only">במקום </span>₪{price.was}
              </s>
            )}
          </p>
        ))}
      </div>
      <button
        type="button"
        onClick={onAdd}
        className={`${styles.press} mt-auto inline-flex w-full cursor-pointer items-center justify-center gap-3 rounded-[14px] border-[3px] border-(--r-ink) bg-(--r-red) px-6 py-4 text-lg font-black text-white hover:bg-(--r-red-deep)`}
      >
        <ShoppingCart className="size-6 shrink-0" strokeWidth={2.5} aria-hidden="true" />
        <span>
          {shipMonth2 ? 'לרכישה מוקדמת' : 'הוספה לסל הקניות'}
          <span className="sr-only">: {name}</span>
        </span>
      </button>
    </div>
  );
}
