import { SALE } from '@/lib/sale';

// Sits above the free shipping bar on every page while the sale is on. A Sun band
// over the Ink one, so the sale is the first thing on the page. The offer gets the
// big line; the no-coupons rule rides smaller, on its own line on phones and
// beside it from md up. No end date here or on the hero tag, at the client's
// request. "Up to", because two bundles carry their own, smaller discount
// (salePrice in lib/products.ts).
export function SaleBar() {
  return (
    <aside
      aria-label={`מבצע ${SALE.name}`}
      className="when-sale bg-[#facc15] px-3 py-2 text-center leading-snug text-[#3a3a3a] md:px-4 md:py-[11px]"
    >
      <p>
        <span className="block text-[17px] font-black md:inline md:text-[21px]">
          מבצע {SALE.name}
          <span className="mx-[0.4em]" aria-hidden="true">·</span>
          <span className="sr-only">, </span>
          עד {SALE.percent}% הנחה על כל האתר
        </span>
        <span className="sr-only">. </span>
        <span className="block text-[12.5px] font-bold md:mr-[1.1em] md:inline md:text-[15px]">
          ללא כפל קופונים
        </span>
      </p>
    </aside>
  );
}
