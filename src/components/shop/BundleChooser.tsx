'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useCart } from '@/components/CartProvider';
import { TrackItemList } from '@/components/tracking/TrackItemList';
import { bundleProducts } from '@/lib/bundle-contents';
import { DEFAULT_BUNDLE_INDEX, bundleIndexFrom } from '@/lib/bundle-selection';
import { bundles } from '@/lib/products';
import { bundlePrices } from '@/lib/shelf-prices';
import { BundleBuyRow } from './BundleBuyRow';
import { BundleCollage } from './BundleCollage';
import { BundlePanel } from './BundlePanel';
import { OptionCard } from './OptionCard';

const MOST_WORKBOOKS = Math.max(...bundles.map((b) => b.workbookQuantity));

function contentsOf(workbooksEach: number): string {
  if (workbooksEach === 0) return '3 ספרים';
  const each = workbooksEach > 1 ? `, ${workbooksEach} מכל נושא` : '';
  return `3 ספרים + ${workbooksEach * 3} חוברות פעילות${each}`;
}

function pictureLabel(workbooksEach: number): string {
  if (workbooksEach === 0) return 'שלושת הספרים';
  return `שלושת הספרים, כל אחד עם ${workbooksEach === 1 ? 'חוברת פעילויות' : 'שתי חוברות פעילויות'}`;
}

// The three trilogy bundles, opening on the one a link asks for; following
// another such link while on the page opens that one.
export function BundleChooser() {
  const param = useSearchParams().get('selected');
  return <Chooser key={param} initialIndex={bundleIndexFrom(param)} />;
}

// One bundle chosen at a time: the picture, the price and the shipping follow.
function Chooser({ initialIndex }: { initialIndex: number }) {
  const { addItems } = useCart();
  const [selected, setSelected] = useState(initialIndex);
  const bundle = bundles[selected];
  const prices = bundlePrices(bundle);

  return (
    <section className="container mx-auto grid gap-10 px-4 py-10 sm:px-6 md:grid-cols-[1fr_1.1fr] md:items-stretch md:gap-14 md:py-16">
      <TrackItemList listId={bundle.id} listName={bundle.name} productIds={[...bundle.bookIds, ...bundle.workbookIds]} />
      <div className="order-2 md:order-1">
        <h1 className="text-4xl font-black leading-tight text-[#545454] md:text-5xl">{bundle.name}</h1>
        <p className="mt-3 text-2xl font-black text-pink-600">{bundle.subtitle}</p>

        <fieldset className="mt-8">
          <legend className="mb-3 text-base font-black text-[#545454]">איזה מארז?</legend>
          <div className="flex flex-col gap-4">
            {bundles.map((b, i) => (
              <OptionCard
                key={b.id}
                name="trilogy-bundle"
                checked={i === selected}
                onSelect={() => setSelected(i)}
                title={b.name}
                contents={contentsOf(b.workbookQuantity)}
                prices={bundlePrices(b)}
                badge={i === DEFAULT_BUNDLE_INDEX ? 'הכי נמכר' : undefined}
              />
            ))}
          </div>
        </fieldset>

        <BundleBuyRow prices={prices} onAdd={() => addItems(bundleProducts(bundle))} />
      </div>

      <div className="order-1 flex md:order-2 md:self-start">
        <BundlePanel ground="bg-pink-100">
          <BundleCollage
            workbooksPerTopic={bundle.workbookQuantity}
            maxPerTopic={MOST_WORKBOOKS}
            label={pictureLabel(bundle.workbookQuantity)}
            sizes="(max-width: 768px) 50vw, 340px"
            className="w-full max-w-[620px]"
          />
        </BundlePanel>
      </div>
    </section>
  );
}
