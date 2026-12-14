interface Props {
  code: string;
  isOn: boolean;
  busy: boolean;
  onChange: (isOn: boolean) => void;
}

export function CouponSwitch({ code, isOn, busy, onChange }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-label={`הקופון ${code}`}
      aria-busy={busy}
      // Not disabled while it saves, which would drop the keyboard's place.
      onClick={() => !busy && onChange(!isOn)}
      className={`flex min-h-[60px] min-w-[60px] shrink-0 flex-col items-center justify-center gap-[3px] px-1 py-1.5 ${busy ? 'opacity-50' : ''}`}
    >
      <span className={`flex h-7 w-12 rounded-full border-2 border-ink p-0.5 ${isOn ? 'justify-end bg-done' : 'bg-rule'}`}>
        <span className="h-5 w-5 rounded-full border-2 border-ink bg-white" />
      </span>
      <span className={`text-[13px] font-bold leading-tight ${isOn ? 'text-done' : 'text-quiet'}`}>{isOn ? 'פועל' : 'כבוי'}</span>
    </button>
  );
}
