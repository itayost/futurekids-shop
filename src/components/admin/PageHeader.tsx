import Link from 'next/link';
import { ChevronRight } from 'lucide-react';

interface Props {
  title: string;
  back: { href: string; label: string };
  // As wide as the admin header, for a screen with two columns.
  isWide?: boolean;
}

// The top of a focused screen. On a phone it takes the place of the admin
// header; on a computer it sits under it.
export function PageHeader({ title, back, isWide = false }: Props) {
  return (
    <div className="border-b-4 border-ink bg-white pb-3.5 pt-1 md:border-0 md:bg-transparent md:pb-0 md:pt-5">
      <div className={`mx-auto px-4 ${isWide ? 'max-w-[1180px] md:px-6' : 'max-w-2xl md:px-0'}`}>
        <Link
          href={back.href}
          className="inline-flex min-h-11 items-center gap-0.5 text-[15px] font-bold underline underline-offset-4 hover:text-ink-strong"
        >
          <ChevronRight aria-hidden className="h-[18px] w-[18px]" />
          {back.label}
        </Link>
        <h1 className="break-words text-2xl font-black leading-tight text-ink-strong">{title}</h1>
      </div>
    </div>
  );
}
