'use client';

import { useState } from 'react';
import Image from 'next/image';
import { BookOpen, Pencil } from 'lucide-react';
import { TOPICS, TOPIC_ORDER, type Topic } from './topics';

// Inside pages of every topic in the bundle, one topic at a time: the book's
// spreads above, the workbook's pages below, laid on the table at a slight tilt.
const TILTS = ['-rotate-[1.2deg]', 'rotate-[1deg]'];

export function TopicSamples({ topics = TOPIC_ORDER }: { topics?: Topic[] }) {
  const [active, setActive] = useState<Topic>(topics[0]);
  const { book, workbook, wash, text } = TOPICS[active];
  const pages = book.examplePages ?? [];
  const spreads = pages.filter((page) => page.source === 'book');
  const worksheets = pages.filter((page) => page.source === 'workbook');

  return (
    <section aria-labelledby="samples-heading" className="container mx-auto px-4 py-16 sm:px-6 md:py-20">
      <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <h2 id="samples-heading" className="text-3xl font-black text-[#545454] sm:text-4xl">
          הצצה לדפים מבפנים
        </h2>
        {topics.length > 1 && (
          <div role="group" aria-label="נושא" className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
            {topics.map((topic) => {
              const selected = topic === active;
              return (
                <button
                  key={topic}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActive(topic)}
                  className={`rounded-xl border-2 border-[#545454] px-1.5 py-2 text-[13px] font-black transition-[transform,box-shadow,background-color] duration-150 sm:px-4 sm:text-base ${
                    selected
                      ? `${TOPICS[topic].fill} text-white shadow-[3px_3px_0_0_#545454]`
                      : 'bg-white text-[#545454] hover:-translate-y-px hover:shadow-[3px_3px_0_0_#545454]'
                  }`}
                >
                  {TOPICS[topic].shortName}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className={`mt-8 rounded-3xl border-4 border-[#545454] ${wash} p-5 sm:p-8`}>
        <h3 className="mb-4 flex items-center gap-2 text-lg font-black text-[#545454]">
          <BookOpen className={`h-5 w-5 ${text}`} aria-hidden="true" />
          מתוך הספר
        </h3>
        <div className="grid gap-5 md:grid-cols-2">
          {spreads.map((page, i) => (
            <div key={page.src} className={`overflow-hidden rounded-xl border-4 border-[#545454] bg-white shadow-[6px_6px_0_0_#545454] ${TILTS[i % 2]}`}>
              <Image src={page.src} alt={`עמוד לדוגמה מתוך הספר ${book.name}`} width={page.width} height={page.height} sizes="(max-width: 768px) 100vw, 45vw" className="h-auto w-full" />
            </div>
          ))}
        </div>

        <h3 className="mb-4 mt-10 flex items-center gap-2 text-lg font-black text-[#545454]">
          <Pencil className={`h-5 w-5 ${text}`} aria-hidden="true" />
          מתוך חוברת הפעילויות
        </h3>
        <div className="grid grid-cols-2 gap-4 sm:gap-6 md:max-w-[640px]">
          {worksheets.map((page, i) => (
            <div key={page.src} className={`overflow-hidden rounded-xl border-4 border-[#545454] bg-white shadow-[6px_6px_0_0_#545454] ${TILTS[(i + 1) % 2]}`}>
              <Image src={page.src} alt={`עמוד לדוגמה מתוך ${workbook.name}`} width={page.width} height={page.height} sizes="(max-width: 768px) 50vw, 320px" className="h-auto w-full" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
