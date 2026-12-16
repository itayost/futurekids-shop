import { useEffect, useRef } from 'react';
import { Plus } from 'lucide-react';
import { ceilingOf, NAME_TOKEN } from '@/lib/email-campaigns/content';
import { Field } from '../../Field';
import { INPUT } from '../FormField';
import { SECOND } from '../styles';

interface Props {
  value: string;
  onChange: (value: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function EmailBodyField({ value, onChange, inputRef }: Props) {
  const cursor = useRef<number | null>(null);

  // The cursor goes on after the name that was put in.
  useEffect(() => {
    if (cursor.current === null) return;
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  }, [value, inputRef]);

  const insertName = () => {
    const from = inputRef.current?.selectionStart ?? value.length;
    const to = inputRef.current?.selectionEnd ?? from;
    cursor.current = from + NAME_TOKEN.length;
    onChange(value.slice(0, from) + NAME_TOKEN + value.slice(to));
  };

  return (
    <div className="flex flex-col gap-2">
      <Field label="מה כותבים">
        {(control) => (
          <textarea
            {...control}
            ref={inputRef}
            rows={8}
            maxLength={ceilingOf('body')}
            dir="auto"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className={`${INPUT} resize-y py-2.5 leading-normal`}
          />
        )}
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <button type="button" onClick={insertName} className={SECOND}>
          <Plus aria-hidden className="h-5 w-5" />
          להוסיף שם פרטי
        </button>
        <span className="text-sm text-quiet">מי שלא נתן שם יקבל &quot;היי,&quot;</span>
      </div>
    </div>
  );
}
