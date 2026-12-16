import { useEffect, useRef } from 'react';
import { Plus } from 'lucide-react';
import { charsLeftText } from '@/lib/admin/whatsapp-text';
import { LIMITS, NAME_TOKEN, toMetaBody, usesName } from '@/lib/wa-marketing/compose';
import { Field } from '../../../Field';
import { INPUT } from '../../FormField';
import { SECOND } from '../../styles';

interface Props {
  value: string;
  errors: string[];
  onChange: (value: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function BodyField({ value, errors, onChange, inputRef }: Props) {
  const cursor = useRef<number | null>(null);
  const left = LIMITS.body - toMetaBody(value).length;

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
      <Field label="מה כותבים ללקוחות" errors={errors}>
        {(control) => (
          <textarea
            {...control}
            ref={inputRef}
            rows={7}
            dir="auto"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className={`${INPUT} resize-y py-2.5 leading-normal`}
          />
        )}
      </Field>
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={insertName} disabled={usesName(value)} className={SECOND}>
          <Plus aria-hidden className="h-5 w-5" />
          להוסיף שם פרטי
        </button>
        <span className={`text-sm ${left < 0 ? 'font-bold text-brick' : 'text-quiet'}`}>{charsLeftText(left)}</span>
      </div>
    </div>
  );
}
