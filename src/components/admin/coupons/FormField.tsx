import { useId } from 'react';
import { CircleAlert } from 'lucide-react';

interface Props extends Omit<React.ComponentProps<'input'>, 'id' | 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  // Takes the place of the hint.
  error?: string;
}

export function FormField({ label, value, onChange, hint, error, className = '', ...input }: Props) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[15px] font-bold text-ink-strong">
        {label}
      </label>
      <input
        {...input}
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? noteId : undefined}
        className={`input-brutal min-h-[50px] w-full px-3 text-right text-ink-strong ${error ? 'border-brick bg-brick-wash' : 'bg-field-fill'} ${className}`}
      />
      {error ? (
        <p id={noteId} className="flex items-start gap-1.5 text-sm font-bold leading-normal text-brick">
          <CircleAlert aria-hidden className="h-[18px] w-[18px] shrink-0" />
          <span>{error}</span>
        </p>
      ) : (
        hint && (
          <p id={noteId} className="text-sm leading-normal text-quiet">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
