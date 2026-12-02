import Image from 'next/image';
import { TOPICS, type Topic } from './topics';

// One topic's picture, filling a square: its workbooks opened like a hand of
// cards so each can be counted, and the book whole and large in front of them.

// In percent of the square. The cards turn around the middle of their bottom edge.
const CARD = { width: 46, bottom: 26, left: 27 };
const CARD_ANGLE = 16;
const BOOK = { size: 62, left: 19, bottom: 2 };

interface TopicCollageProps {
  topic: Topic;
  workbooks: number;
  label: string;
  sizes?: string;
  // Sets the square's size.
  className?: string;
}

export function TopicCollage({ topic, workbooks, label, sizes = '(max-width: 768px) 60vw, 390px', className = 'w-full' }: TopicCollageProps) {
  const info = TOPICS[topic];
  return (
    <div role="img" aria-label={label} className={`relative isolate aspect-square ${className}`}>
      {Array.from({ length: workbooks }, (_, i) => (
        <div
          key={i}
          className="absolute aspect-[707/1000] origin-bottom"
          style={{
            left: `${CARD.left}%`,
            bottom: `${CARD.bottom}%`,
            width: `${CARD.width}%`,
            transform: `rotate(${(i - (workbooks - 1) / 2) * CARD_ANGLE}deg)`,
          }}
        >
          <Image src={info.workbook.image} alt="" fill sizes={sizes} className="object-contain drop-shadow-[2px_3px_5px_rgba(0,0,0,0.28)]" />
        </div>
      ))}
      <div className="absolute aspect-square" style={{ left: `${BOOK.left}%`, bottom: `${BOOK.bottom}%`, width: `${BOOK.size}%` }}>
        <Image src={info.book.image} alt="" fill sizes={sizes} className="object-contain drop-shadow-[3px_6px_8px_rgba(0,0,0,0.3)]" />
      </div>
    </div>
  );
}
