'use client';

import { useId } from 'react';
import { Search } from 'lucide-react';

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

export function SearchField({ label, value, onChange }: Props) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[15px] font-bold text-ink-strong">
        {label}
      </label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-quiet" />
        <input
          id={id}
          type="search"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="input-brutal min-h-[50px] w-full bg-field-fill pe-3 ps-[46px] text-ink-strong"
        />
      </div>
    </div>
  );
}
