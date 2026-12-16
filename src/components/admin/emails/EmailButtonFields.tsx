import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { EMAIL_BUTTON_PLACES, emailPlaceOf, OTHER_PLACE } from '@/lib/admin/email-editor';
import { ceilingOf, LIMITS } from '@/lib/email-campaigns/content';
import { Field } from '../../Field';
import { INPUT } from '../FormField';
import type { EmailText } from './email-work';

type ButtonText = Pick<EmailText, 'buttonLabel' | 'buttonUrl'>;

interface Props {
  text: ButtonText;
  onChange: (changes: Partial<ButtonText>) => void;
  urlRef: React.RefObject<HTMLInputElement | null>;
}

// Where the button leads is picked by name, so that nobody has to copy an
// address from the browser. The label stops at the limit.
export function EmailButtonFields({ text, onChange, urlRef }: Props) {
  const [place, setPlace] = useState(() => emailPlaceOf(text.buttonUrl));

  const pick = (next: string) => {
    setPlace(next);
    onChange({ buttonUrl: next === OTHER_PLACE ? '' : next });
  };

  return (
    <div className="flex flex-col gap-5">
      <Field label="לאן הכפתור מוביל">
        {(control) => (
          <div className="relative">
            <select {...control} value={place} onChange={(event) => pick(event.target.value)} className={`${INPUT} ps-3 pe-10`}>
              {place === '' && <option value="">לבחור דף...</option>}
              {EMAIL_BUTTON_PLACES.map(({ label, url }) => (
                <option key={url} value={url}>
                  {label}
                </option>
              ))}
              <option value={OTHER_PLACE}>קישור אחר...</option>
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute end-3 top-1/2 h-5 w-5 -translate-y-1/2" />
          </div>
        )}
      </Field>
      {place === OTHER_PLACE && (
        <Field label="הקישור" hint="צריך להתחיל ב-https://">
          {(control) => (
            <input
              {...control}
              ref={urlRef}
              type="url"
              dir="ltr"
              maxLength={ceilingOf('buttonUrl')}
              autoComplete="off"
              value={text.buttonUrl}
              onChange={(event) => onChange({ buttonUrl: event.target.value })}
              className={INPUT}
            />
          )}
        </Field>
      )}
      <Field label="מה כתוב על הכפתור" hint={`עד ${LIMITS.buttonLabel} תווים (${text.buttonLabel.length} מתוך ${LIMITS.buttonLabel})`}>
        {(control) => (
          <input
            {...control}
            autoComplete="off"
            maxLength={LIMITS.buttonLabel}
            value={text.buttonLabel}
            onChange={(event) => onChange({ buttonLabel: event.target.value.slice(0, LIMITS.buttonLabel) })}
            className={INPUT}
          />
        )}
      </Field>
    </div>
  );
}
