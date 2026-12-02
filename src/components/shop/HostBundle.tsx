'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useCart } from '@/components/CartProvider';
import { TrackItemList } from '@/components/tracking/TrackItemList';
import { bundleProducts, topicSetProducts } from '@/lib/bundle-contents';
import { hostBundle, hostTopicBundle } from '@/lib/products';
import { bundlePrices } from '@/lib/shelf-prices';
import { BundleBuyRow } from './BundleBuyRow';
import { BundleCollage } from './BundleCollage';
import { BundlePanel } from './BundlePanel';
import { OptionCard } from './OptionCard';
import { TopicCollage } from './TopicCollage';
import { TopicSamples } from './TopicSamples';
import { TOPICS, TOPIC_ORDER, type Topic } from './topics';

type Option = 'full' | 'single';

const FULL_PRICES = bundlePrices(hostBundle);
const SINGLE_PRICES = bundlePrices(hostTopicBundle);

function TopicPicker({ topic, onPick }: { topic: Topic; onPick: (topic: Topic) => void }) {
  return (
    <div role="radiogroup" aria-label="איזה נושא?" className="mt-4 flex flex-wrap gap-2">
      {TOPIC_ORDER.map((t) => {
        const { shortName, fill, wash } = TOPICS[t];
        return (
          <label
            key={t}
            className={`cursor-pointer rounded-xl border-2 border-[#545454] px-4 py-2 text-sm font-black transition-[transform,box-shadow] duration-150 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-yellow-400 sm:text-base ${
              t === topic ? `${fill} text-white shadow-[3px_3px_0_0_#545454]` : `${wash} text-[#545454] hover:-translate-y-px`
            }`}
          >
            <input type="radio" name="host-topic" checked={t === topic} onChange={() => onPick(t)} className="sr-only" />
            {shortName}
          </label>
        );
      })}
    </div>
  );
}

// The host bundle: the whole trilogy for a group, or a single topic of it.
export function HostBundle() {
  const { addItems } = useCart();
  const [option, setOption] = useState<Option>('full');
  const [topic, setTopic] = useState<Topic>('ai');
  const isFull = option === 'full';
  const { book, workbook } = TOPICS[topic];
  const pictureLabel = isFull ? 'שלושת הספרים, כל אחד עם ארבע חוברות פעילות' : `${book.name} עם ארבע חוברות פעילות`;

  return (
    <>
      <TrackItemList
        listId={isFull ? hostBundle.id : hostTopicBundle.id}
        listName={hostBundle.name}
        productIds={isFull ? [...hostBundle.bookIds, ...hostBundle.workbookIds] : [book.id, workbook.id]}
      />
      <section className="container mx-auto grid gap-10 px-4 py-10 sm:px-6 md:grid-cols-[1fr_1.1fr] md:items-stretch md:gap-14 md:py-16">
        <div className="order-2 md:order-1">
          <h1 className="text-4xl font-black leading-tight text-[#545454] md:text-5xl">{hostBundle.name}</h1>
          <p className="mt-3 text-2xl font-black leading-snug text-pink-600">ספר אחד לקבוצה, חוברת לכל ילד</p>
          <p className="mt-4 max-w-[52ch] text-lg leading-relaxed text-gray-700">
            מתאים לעבודה בקבוצה בבית ספר או במסגרת בית מארח, ומשתלב נהדר עם מערכי השיעור שכבר קיימים באתר.
          </p>

          <fieldset className="mt-8">
            <legend className="mb-3 text-base font-black text-[#545454]">מה להזמין?</legend>
            <div className="flex flex-col gap-3">
              <OptionCard
                name="host-option"
                checked={isFull}
                onSelect={() => setOption('full')}
                title="המארז המלא"
                contents="3 ספרים + 12 חוברות, 4 מכל נושא"
                prices={FULL_PRICES}
              />
              <OptionCard
                name="host-option"
                checked={!isFull}
                onSelect={() => setOption('single')}
                title="נושא אחד"
                contents="ספר + 4 חוברות"
                prices={SINGLE_PRICES}
              />
            </div>
            {!isFull && <TopicPicker topic={topic} onPick={setTopic} />}
          </fieldset>

          <BundleBuyRow
            prices={isFull ? FULL_PRICES : SINGLE_PRICES}
            onAdd={() => addItems(isFull ? bundleProducts(hostBundle) : topicSetProducts(book.id))}
          />
        </div>

        <div className="order-1 flex md:order-2 md:self-start">
          <BundlePanel ground="bg-[#fefce8]">
            {isFull ? (
              <BundleCollage
                workbooksPerTopic={hostBundle.workbookQuantity}
                label={pictureLabel}
                sizes="(max-width: 768px) 50vw, 340px"
                className="w-full max-w-[620px]"
              />
            ) : (
              <TopicCollage
                topic={topic}
                workbooks={hostTopicBundle.workbookQuantity}
                label={pictureLabel}
                className="w-full max-w-[620px]"
              />
            )}
          </BundlePanel>
        </div>
      </section>

      <section aria-labelledby="lessons-heading" className="bg-[#545454] text-white">
        <div className="container mx-auto flex flex-col gap-6 px-4 py-12 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 id="lessons-heading" className="text-3xl font-black">יחד עם מערכי השיעור</h2>
            <p className="mt-3 max-w-[56ch] text-lg leading-relaxed text-gray-200">
              באתר יש שלושה מערכי שיעור מוכנים, אחד בהשראת כל ספר בסדרה, פתוחים להורדה ולשימוש חופשי בכיתה או בבית.
            </p>
          </div>
          <Link
            href="/lessons"
            className="btn-retro inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl border-2 border-[#545454] bg-white px-8 py-4 text-lg font-black text-[#545454] hover:bg-pink-50 md:self-auto"
          >
            למערכי השיעור
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <TopicSamples key={isFull ? 'all' : topic} topics={isFull ? TOPIC_ORDER : [topic]} />
    </>
  );
}
