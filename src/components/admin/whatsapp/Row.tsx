import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { SHEET } from '../styles';

interface Props {
  lead: React.ReactNode;
  title: string;
  more?: React.ReactNode;
  // Where the row leads, or what it does. Without either it only tells
  // something.
  href?: string;
  onClick?: () => void;
  // Under the line, outside the way: what has a button of its own.
  after?: React.ReactNode;
}

// One line of a sheet: a sign, what it is, and the way to it.
export function Row({ lead, title, more, href, onClick, after }: Props) {
  const look = 'flex min-h-[60px] w-full items-center gap-3 px-3.5 py-[11px] text-start';
  const isWay = href !== undefined || onClick !== undefined;
  const content = (
    <>
      {lead}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="break-words font-bold leading-snug text-ink-strong">{title}</span>
        {more && <span className="text-sm leading-normal text-quiet">{more}</span>}
      </span>
      {isWay && <ChevronLeft aria-hidden className="h-5 w-5 shrink-0 text-quiet" />}
    </>
  );
  const way = () => {
    if (href) {
      return (
        <Link href={href} className={`${look} hover:bg-yellow-100`}>
          {content}
        </Link>
      );
    }
    if (!onClick) return <div className={look}>{content}</div>;
    return (
      <button type="button" onClick={onClick} className={`${look} hover:bg-yellow-100`}>
        {content}
      </button>
    );
  };
  return (
    <li>
      {way()}
      {after}
    </li>
  );
}

export const Sheet = ({ children }: { children: React.ReactNode }) => <ul className={SHEET}>{children}</ul>;
