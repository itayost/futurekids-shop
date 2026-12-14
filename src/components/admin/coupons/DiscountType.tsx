import type { DiscountType as Type } from '@/lib/coupons';

const TYPES: { value: Type; label: string }[] = [
  { value: 'percent', label: 'אחוזים' },
  { value: 'fixed', label: 'סכום בשקלים' },
];

export function DiscountType({ value, onChange }: { value: Type; onChange: (value: Type) => void }) {
  return (
    <fieldset>
      <legend className="pb-1.5 text-[15px] font-bold text-ink-strong">סוג ההנחה</legend>
      <div className="grid grid-cols-2 gap-1 rounded-[13px] border-2 border-ink bg-white p-[3px]">
        {TYPES.map((type) => (
          <label
            key={type.value}
            className="flex min-h-[46px] cursor-pointer items-center justify-center rounded-[9px] px-2 text-center font-bold text-ink hover:bg-yellow-50 has-[:checked]:bg-ink has-[:checked]:text-white has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
          >
            <input
              type="radio"
              name="discount_type"
              value={type.value}
              checked={type.value === value}
              onChange={() => onChange(type.value)}
              className="sr-only"
            />
            {type.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
