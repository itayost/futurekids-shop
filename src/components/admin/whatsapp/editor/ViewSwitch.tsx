import { Eye, Pencil } from 'lucide-react';

export type View = 'write' | 'look';

const VIEWS = [
  { value: 'write', label: 'כתיבה', icon: Pencil },
  { value: 'look', label: 'איך זה ייראה', icon: Eye },
] as const;

// A phone has room for one of the two. A computer shows both.
export function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <div role="group" aria-label="כתיבה או תצוגה" className="grid grid-cols-2 gap-1 rounded-[13px] border-2 border-ink bg-white p-[3px] md:hidden">
      {VIEWS.map(({ value, label, icon: Icon }) => {
        const isOn = value === view;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={isOn}
            onClick={() => onChange(value)}
            className={`flex min-h-[46px] items-center justify-center gap-2 rounded-[9px] ${isOn ? 'bg-ink font-black text-white' : 'font-bold hover:bg-yellow-50'}`}
          >
            <Icon aria-hidden className="h-[18px] w-[18px]" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
