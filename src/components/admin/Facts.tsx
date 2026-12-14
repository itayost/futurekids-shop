import { SHEET } from './styles';

// Numbers, emails and codes in Latin letters keep their own direction.
export const Ltr = ({ children }: { children: string }) => (
  <span dir="ltr" className="break-all">
    {children}
  </span>
);

export interface Fact {
  name: string;
  // A fact without a value is not drawn.
  value: React.ReactNode;
  more?: string;
}

export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className={SHEET}>
      {facts
        .filter(({ value }) => value)
        .map(({ name, value, more }) => (
          <div key={name} className="flex gap-3 px-3.5 py-3">
            <dt className="w-20 shrink-0 text-[15px] text-quiet">{name}</dt>
            <dd className="min-w-0 font-bold leading-snug text-ink-strong">
              {value}
              {more && <span className="block pt-0.5 text-sm font-normal text-quiet">{more}</span>}
            </dd>
          </div>
        ))}
    </dl>
  );
}
