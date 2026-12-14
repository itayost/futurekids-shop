'use client';

interface Props<T extends string> {
  // What the filter chooses, for a screen reader.
  label: string;
  options: readonly { value: T; label: string }[];
  counts: Record<T, number>;
  value: T;
  onChange: (value: T) => void;
}

// One control that both counts and filters.
export function FilterBar<T extends string>({ label, options, counts, value, onChange }: Props<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid auto-cols-fr grid-flow-col gap-1 rounded-[13px] border-2 border-ink bg-white p-[3px] md:inline-flex"
    >
      {options.map((option) => {
        const isOn = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isOn}
            onClick={() => onChange(option.value)}
            className={`flex min-h-[58px] flex-col items-center justify-center rounded-[9px] px-0.5 py-1 font-bold md:min-h-[46px] md:flex-row md:gap-2 md:px-4 ${
              isOn ? 'bg-ink text-white' : 'text-ink hover:bg-yellow-50'
            }`}
          >
            <span className="text-xl font-black leading-tight md:text-lg">{counts[option.value]}</span>
            <span className="text-sm leading-tight md:text-[15px]">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
