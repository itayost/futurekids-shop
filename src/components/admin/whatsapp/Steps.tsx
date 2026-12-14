const STEPS = ['כתיבה', 'אישור Meta', 'בדיקה אצלי', 'שליחה'] as const;

export type StepNumber = 1 | 2 | 3 | 4;

// Where a message is on its way to the customers.
export function Steps({ at, hasProblem = false }: { at: StepNumber; hasProblem?: boolean }) {
  const bar = (step: number) => {
    if (step < at) return 'bg-ink';
    if (step > at) return 'bg-white';
    return hasProblem ? 'bg-brick' : 'bg-marker-pink-deep';
  };
  return (
    <ol aria-label="השלבים של ההודעה" className="grid grid-cols-4 gap-1.5">
      {STEPS.map((label, index) => {
        const isNow = index + 1 === at;
        return (
          <li key={label} aria-current={isNow ? 'step' : undefined} className="flex flex-col gap-1.5">
            <span aria-hidden className={`h-2.5 rounded-full border-2 border-ink ${bar(index + 1)}`} />
            <span className={`text-sm leading-tight ${isNow ? 'font-black text-ink-strong' : 'text-quiet'}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
