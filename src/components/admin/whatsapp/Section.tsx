import { useId } from 'react';

// A part of a screen under a heading of its own.
export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2.5">
      <h2 id={id} className="text-lg font-black leading-tight text-ink-strong">
        {title}
      </h2>
      {children}
    </section>
  );
}
