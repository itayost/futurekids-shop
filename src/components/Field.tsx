import { useId } from 'react';
import { CircleAlert } from 'lucide-react';

interface Control {
  id: string;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
}

interface Props {
  label: string;
  isOptional?: boolean;
  hint?: string;
  // They take the place of the hint.
  errors?: string[];
  // The control itself, with what ties it to the label and to the note.
  children: (control: Control) => React.ReactNode;
}

export function Field({ label, isOptional = false, hint, errors = [], children }: Props) {
  const id = useId();
  const noteId = `${id}-note`;
  const isWrong = errors.length > 0;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[15px] font-bold text-ink-strong">
        {label}
        {isOptional && <span className="font-normal text-quiet"> (לא חובה)</span>}
      </label>
      {children({ id, 'aria-invalid': isWrong || undefined, 'aria-describedby': isWrong || hint ? noteId : undefined })}
      {isWrong ? (
        <div id={noteId} className="flex flex-col gap-1">
          {errors.map((text) => (
            <p key={text} className="flex items-start gap-1.5 text-sm font-bold leading-normal text-brick">
              <CircleAlert aria-hidden className="h-[18px] w-[18px] shrink-0" />
              <span>{text}</span>
            </p>
          ))}
        </div>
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
