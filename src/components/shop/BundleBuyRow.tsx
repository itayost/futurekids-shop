import { ShoppingCart, Truck } from 'lucide-react';
import { shippingLine, type ShownPrice } from '@/lib/shelf-prices';
import { PriceNow } from './ShelfPrice';

// A bundle page's one action: add it, at the price in force, with the shipping
// that price earns.
export function BundleBuyRow({ prices, onAdd }: { prices: ShownPrice[]; onAdd: () => void }) {
  return (
    <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
      <button
        type="button"
        onClick={onAdd}
        className="btn-retro flex items-center justify-center gap-2 rounded-xl border-2 border-[#545454] bg-pink-500 px-10 py-4 text-lg font-black text-white hover:bg-pink-600"
      >
        <ShoppingCart className="h-5 w-5" aria-hidden="true" />
        <span>
          הוספה לסל · <PriceNow prices={prices} />
        </span>
      </button>
      {prices.map((price) => {
        const line = shippingLine(price.now);
        return (
          line && (
            <p key={price.key} className={`${price.className} flex items-center gap-2 text-sm font-bold text-emerald-700`}>
              <Truck className="h-5 w-5" aria-hidden="true" />
              {line}
            </p>
          )
        );
      })}
    </div>
  );
}
