import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { BUTTON_PLACES, placeOf } from '@/lib/admin/message-editor';
import { LIMITS, type MessageDraft } from '@/lib/wa-marketing/compose';
import { Field } from '../../../Field';
import { INPUT } from '../../FormField';

type ButtonDraft = Pick<MessageDraft, 'buttonLabel' | 'buttonUrl'>;

interface Props {
  draft: ButtonDraft;
  errors: Record<keyof ButtonDraft, string[]>;
  onChange: (changes: Partial<ButtonDraft>) => void;
  refs: Record<keyof ButtonDraft, React.RefObject<HTMLInputElement | null>>;
}

// Where the button leads is picked by name, so that nobody has to copy an
// address from the browser.
export function ButtonFields({ draft, errors, onChange, refs }: Props) {
  const [place, setPlace] = useState(placeOf(draft.buttonUrl));
  const hasButton = place !== 'none';

  const pick = (next: string) => {
    setPlace(next);
    if (next === 'none') return onChange({ buttonLabel: '', buttonUrl: '' });
    onChange({ buttonUrl: next === 'other' ? '' : next });
  };

  return (
    <div className="grid gap-5 md:grid-cols-2 md:gap-4">
      <Field label="לאן הכפתור מוביל">
        {(control) => (
          <div className="relative">
            <select {...control} value={place} onChange={(event) => pick(event.target.value)} className={`${INPUT} ps-3 pe-10`}>
              <option value="none">בלי כפתור</option>
              {BUTTON_PLACES.map(({ label, url }) => (
                <option key={url} value={url}>
                  {label}
                </option>
              ))}
              <option value="other">קישור אחר...</option>
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute end-3 top-1/2 h-5 w-5 -translate-y-1/2" />
          </div>
        )}
      </Field>
      {place === 'other' && (
        <Field label="הקישור" errors={errors.buttonUrl}>
          {(control) => (
            <input
              {...control}
              ref={refs.buttonUrl}
              type="url"
              dir="ltr"
              autoComplete="off"
              value={draft.buttonUrl}
              onChange={(event) => onChange({ buttonUrl: event.target.value })}
              className={INPUT}
            />
          )}
        </Field>
      )}
      {hasButton && (
        <Field label="מה כתוב על הכפתור" hint={`עד ${LIMITS.buttonLabel} תווים`} errors={errors.buttonLabel}>
          {(control) => (
            <input
              {...control}
              ref={refs.buttonLabel}
              autoComplete="off"
              value={draft.buttonLabel}
              onChange={(event) => onChange({ buttonLabel: event.target.value })}
              className={INPUT}
            />
          )}
        </Field>
      )}
    </div>
  );
}
