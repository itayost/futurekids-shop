import { CircleCheck } from 'lucide-react';

// One of the three shipping steps: waiting its turn, open now, or done.
export type StepState = 'later' | 'now' | 'done';

interface Props {
  number: number;
  title: string;
  state: StepState;
  children?: React.ReactNode;
}

export function ShipStep({ number, title, state, children }: Props) {
  return (
    <li aria-current={state === 'now' ? 'step' : undefined} className="flex gap-3">
      {state === 'done' ? (
        <CircleCheck role="img" aria-label="הושלם" className="h-[30px] w-[30px] shrink-0 text-done" />
      ) : (
        <span
          aria-hidden
          className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border-2 bg-white font-black ${
            state === 'now' ? 'border-ink text-ink-strong' : 'border-[#9a978c] text-quiet'
          }`}
        >
          {number}
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 pt-0.5">
        <h2 className={`text-lg font-black leading-tight ${state === 'later' ? 'text-quiet' : 'text-ink-strong'}`}>{title}</h2>
        {children}
      </div>
    </li>
  );
}
