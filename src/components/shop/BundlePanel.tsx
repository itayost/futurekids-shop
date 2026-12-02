import type { ReactNode } from 'react';
import { SwingTag } from '@/components/sale/SwingTag';
import { SALE } from '@/lib/sale';

// The square a bundle's picture fills on its own page, with the sale's tag tied
// to the corner while the sale runs.
export function BundlePanel({ ground, children }: { ground: string; children: ReactNode }) {
  return (
    <div
      className={`relative flex aspect-square w-full items-center justify-center rounded-3xl border-4 border-[#545454] p-3 shadow-[8px_8px_0_0_#545454] sm:p-5 ${ground}`}
    >
      <SwingTag className="when-sale absolute -top-4 left-6 z-10" size="chip" rotate={-4} value={`מבצע ${SALE.name}`} />
      {children}
    </div>
  );
}
