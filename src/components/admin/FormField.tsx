import { Field } from '../Field';

interface Props extends Omit<React.ComponentProps<'input'>, 'id' | 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  // Takes the place of the hint.
  error?: string;
}

export const INPUT = 'input-brutal min-h-[50px] w-full bg-field-fill px-3 text-right text-ink-strong';

export function FormField({ label, value, onChange, hint, error, className = '', ...input }: Props) {
  return (
    <Field label={label} hint={hint} errors={error ? [error] : []}>
      {(control) => (
        <input
          {...input}
          {...control}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`${INPUT} ${className}`}
        />
      )}
    </Field>
  );
}
