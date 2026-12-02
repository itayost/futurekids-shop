import Image from 'next/image';
import { TOPICS, type Topic } from './topics';

// A bundle's picture after the client's own package collage: the three books
// overlapping to fill a square, with the bundle's workbooks fanned over the
// corner. Drawn from the real covers so it sits on any ground, and the number of
// workbooks is the number in the bundle. Where the buyer can change that number,
// every slot up to the most is rendered, so workbooks slide in and out.

// Book positions in percent of the square, back to front. With no workbooks to
// fill the corner, the front book moves to the middle.
const BOOKS: { topic: Topic; left: number; top: number; rotate: number; alone?: number }[] = [
  { topic: 'ai', left: 6.9, top: 6.1, rotate: -15 },
  { topic: 'algorithms', left: 43.8, top: 3.5, rotate: 0 },
  { topic: 'encryption', left: 0.5, top: 36.9, rotate: 0, alone: 22.9 },
];
const BOOK_SIZE = 54.3;

// The workbook fan, back to front, grouped by topic.
const FAN_ORDER: Topic[] = ['ai', 'algorithms', 'encryption'];
const WORKBOOK = { left: 54.8, top: 42, width: 38.1, ratio: 1000 / 707, rotate: -15 };
// How far the fan may open, in percent of the square: an even step for a few
// workbooks, closer together for a big set so it stays off the front book's title.
const FAN_STEP = 4;
const FAN_SPREAD = 9;
// How much each step also lifts, as a share of the step.
const FAN_LIFT = 0.1;

const MOVE = 'transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none';

interface BundleCollageProps {
  workbooksPerTopic: number;
  // The most the buyer can choose on this page; defaults to the count shown.
  maxPerTopic?: number;
  label: string;
  sizes?: string;
  // Sets the square's size.
  className?: string;
}

export function BundleCollage({
  workbooksPerTopic,
  maxPerTopic = workbooksPerTopic,
  label,
  sizes = '(max-width: 1024px) 28vw, 240px',
  className = 'w-full',
}: BundleCollageProps) {
  const shownCount = FAN_ORDER.length * workbooksPerTopic;
  const step = shownCount > 1 ? Math.min(FAN_STEP, FAN_SPREAD / (shownCount - 1)) : 0;

  return (
    <div role="img" aria-label={label} className={`relative isolate aspect-square ${className}`}>
      {BOOKS.map(({ topic, left, top, rotate, alone }) => {
        const shift = alone !== undefined && workbooksPerTopic === 0 ? ((alone - left) / BOOK_SIZE) * 100 : 0;
        return (
          <div
            key={topic}
            className={`absolute aspect-square ${MOVE}`}
            style={{ left: `${left}%`, top: `${top}%`, width: `${BOOK_SIZE}%`, transform: `translateX(${shift}%) rotate(${rotate}deg)` }}
          >
            <Image src={TOPICS[topic].book.image} alt="" fill sizes={sizes} className="object-contain drop-shadow-[3px_6px_8px_rgba(0,0,0,0.28)]" />
          </div>
        );
      })}
      {FAN_ORDER.flatMap((topic, topicIndex) =>
        Array.from({ length: maxPerTopic }, (_, copy) => {
          const isShown = copy < workbooksPerTopic;
          // Hidden copies wait under the topic's first one.
          const place = topicIndex * workbooksPerTopic + (isShown ? copy : 0);
          const back = Math.max(0, shownCount - 1 - place) * step;
          const x = (-back / WORKBOOK.width) * 100;
          const y = ((-back * FAN_LIFT) / (WORKBOOK.width * WORKBOOK.ratio)) * 100;
          return (
            <div
              key={`${topic}-${copy}`}
              className={`absolute aspect-[707/1000] ${MOVE}`}
              style={{
                left: `${WORKBOOK.left}%`,
                top: `${WORKBOOK.top}%`,
                width: `${WORKBOOK.width}%`,
                transform: `translate(${x}%, ${y}%) rotate(${WORKBOOK.rotate}deg)`,
                opacity: isShown ? 1 : 0,
              }}
            >
              <Image src={TOPICS[topic].workbook.image} alt="" fill sizes={sizes} className="object-contain drop-shadow-[2px_3px_4px_rgba(0,0,0,0.25)]" />
            </div>
          );
        })
      )}
    </div>
  );
}
