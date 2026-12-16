const STEPS = ['כתיבה', 'בדיקה אצלי', 'שליחה'] as const;

// Where she is on the way from a draft to a sent email. The ones behind her are
// filled, the one she is on is pink.
export function EmailSteps({ at }: { at: 1 | 2 | 3 }) {
  return (
    <ol aria-label="שלבי המייל" className="m-0 grid list-none grid-cols-3 gap-1.5 p-0">
      {STEPS.map((label, index) => {
        const step = index + 1;
        const isHere = step === at;
        const bar = isHere ? 'bg-marker-pink-deep' : step < at ? 'bg-ink' : 'bg-white';
        return (
          <li key={label} aria-current={isHere ? 'step' : undefined} className="flex flex-col gap-1.5">
            <span aria-hidden className={`block h-2.5 rounded-[5px] border-2 border-ink ${bar}`} />
            <span className={`text-sm leading-tight ${isHere ? 'font-black text-ink-strong' : 'font-medium text-quiet'}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
