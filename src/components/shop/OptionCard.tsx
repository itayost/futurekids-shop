import type { ShownPrice } from '@/lib/shelf-prices';

// One choice in a bundle picker: a radio drawn as an outlined card that thickens
// and casts its shadow when chosen, with the price on the far edge.
interface OptionCardProps {
  name: string;
  checked: boolean;
  onSelect: () => void;
  title: string;
  contents: string;
  prices: ShownPrice[];
  badge?: string;
}

export function OptionCard({ name, checked, onSelect, title, contents, prices, badge }: OptionCardProps) {
  return (
    <label
      className={`relative flex cursor-pointer items-center gap-4 rounded-2xl border-[#545454] bg-white px-4 py-4 transition-[box-shadow,transform] duration-150 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-yellow-400 sm:px-5 ${
        checked ? 'border-4 shadow-[5px_5px_0_0_#545454]' : 'border-2 hover:-translate-y-px hover:shadow-[3px_3px_0_0_#545454]'
      }`}
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="sr-only" />
      <span
        aria-hidden="true"
        className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-[3px] border-[#545454] ${checked ? 'bg-pink-500' : 'bg-white'}`}
      >
        {checked && <span className="h-2 w-2 rounded-full bg-white" />}
      </span>
      <span className="flex-1">
        <span className="block text-lg font-black text-[#545454]">{title}</span>
        <span className="block text-sm font-bold text-gray-600">{contents}</span>
      </span>
      {prices.map((price) => (
        <span key={price.key} className={`${price.className} flex flex-col items-end leading-tight`}>
          <span className="text-2xl font-black tabular-nums text-[#545454]">₪{price.now}</span>
          {price.was && (
            <s className="text-sm font-bold tabular-nums text-[#767676]">
              <span className="sr-only">במקום </span>₪{price.was}
            </s>
          )}
        </span>
      ))}
      {badge && (
        <span className="absolute -top-3 left-4 -rotate-[4deg] rounded-md border-2 border-[#545454] bg-pink-500 px-2 py-0.5 text-xs font-black text-white shadow-[2px_2px_0_0_#545454]">
          {badge}
        </span>
      )}
    </label>
  );
}
