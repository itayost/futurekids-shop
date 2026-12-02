import type { ShownPrice } from '@/lib/shelf-prices';

// A price on the shelf, quieter than the product: the price now, the old one
// struck, and a small yellow note naming the sale. Every price the offer can have
// is rendered; the head clock shows the one in force.
export function ShelfPrice({ prices }: { prices: ShownPrice[] }) {
  return (
    <>
      {prices.map((price) => (
        <p key={price.key} className={`${price.className} flex flex-wrap items-baseline gap-x-1.5 gap-y-1 sm:gap-x-2`}>
          <span className="text-base font-medium tabular-nums text-[#545454]">₪{price.now}</span>
          {price.was && (
            <s className="text-sm tabular-nums text-[#767676]">
              <span className="sr-only">במקום </span>₪{price.was}
            </s>
          )}
          {price.tag && (
            <span className="rounded bg-yellow-300 px-1 py-px text-xs font-medium text-[#3a3a3a] sm:px-1.5">{price.tag}</span>
          )}
        </p>
      ))}
    </>
  );
}

// The figure alone, for a button or a sentence.
export function PriceNow({ prices }: { prices: ShownPrice[] }) {
  return (
    <>
      {prices.map((price) => (
        <span key={price.key} className={`${price.className} tabular-nums`}>
          ₪{price.now}
        </span>
      ))}
    </>
  );
}
