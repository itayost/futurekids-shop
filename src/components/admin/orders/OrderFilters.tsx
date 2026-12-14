'use client';

import type { OrderFilter } from '@/lib/admin/orders';

const FILTERS: { value: OrderFilter; label: string }[] = [
  { value: 'ready', label: 'לשליחה' },
  { value: 'unpaid', label: 'בלי תשלום' },
  { value: 'sent', label: 'נשלחו' },
  { value: 'all', label: 'הכול' },
];

interface Props {
  counts: Record<OrderFilter, number>;
  value: OrderFilter;
  onChange: (value: OrderFilter) => void;
}

// One control that both counts and filters.
export function OrderFilters({ counts, value, onChange }: Props) {
  return (
    <div
      role="group"
      aria-label="איזה הזמנות להציג"
      className="grid grid-cols-4 gap-1 rounded-[13px] border-2 border-ink bg-white p-[3px] md:inline-flex"
    >
      {FILTERS.map(({ value: option, label }) => {
        const isOn = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={isOn}
            onClick={() => onChange(option)}
            className={`flex min-h-[58px] flex-col items-center justify-center rounded-[9px] px-0.5 py-1 font-bold md:min-h-[46px] md:flex-row md:gap-2 md:px-4 ${
              isOn ? 'bg-ink text-white' : 'text-ink hover:bg-yellow-50'
            }`}
          >
            <span className="text-xl font-black leading-tight md:text-lg">{counts[option]}</span>
            <span className="text-sm leading-tight md:text-[15px]">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
