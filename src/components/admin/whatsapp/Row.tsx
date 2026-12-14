import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { SHEET } from '../styles';

interface Props {
  lead: React.ReactNode;
  title: string;
  more?: React.ReactNode;
  // Without an address the row only tells something.
  href?: string;
}

// One line of a sheet: a sign, what it is, and the way to it.
export function Row({ lead, title, more, href }: Props) {
  const look = 'flex min-h-[60px] items-center gap-3 px-3.5 py-[11px]';
  const content = (
    <>
      {lead}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="break-words font-bold leading-snug text-ink-strong">{title}</span>
        {more && <span className="text-sm leading-normal text-quiet">{more}</span>}
      </span>
      {href && <ChevronLeft aria-hidden className="h-5 w-5 shrink-0 text-quiet" />}
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} className={`${look} hover:bg-yellow-100`}>
          {content}
        </Link>
      ) : (
        <div className={look}>{content}</div>
      )}
    </li>
  );
}

export const Sheet = ({ children }: { children: React.ReactNode }) => <ul className={SHEET}>{children}</ul>;
