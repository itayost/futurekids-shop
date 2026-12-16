import { useRef, useState } from 'react';
import { Gift } from 'lucide-react';
import { forceCartSync } from '@/lib/cart-sync';
import type { ClubOffer } from '@/lib/club-popup';
import { trackLead } from '@/lib/pixel';
import { SALE } from '@/lib/sale';
import { POPUP_CONSENT_TEXT, POPUP_PHONE_ERROR, POPUP_PHONE_HINT } from '@/lib/whatsapp/consent-text';
import { normalizeIsraeliMobile } from '@/lib/whatsapp/phone';
import { Field } from '../Field';
import { writeState } from './storage';

const COUPON_PERCENT = 10;
const FAILED_TEXT = 'שגיאה בהרשמה, נסו שוב';

const INPUT = 'input-brutal min-h-[50px] w-full bg-gray-50 px-3 text-right';

interface Props {
  offer: ClubOffer;
  onJoined: () => void;
  onDismiss: () => void;
}

export function ClubForm({ offer, onJoined, onDismiss }: Props) {
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [phone, setPhone] = useState('');
  const [isPhoneWrong, setPhoneWrong] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const phoneInput = useRef<HTMLInputElement>(null);

  const showPhoneError = () => {
    setPhoneWrong(true);
    phoneInput.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const honeypot = new FormData(e.currentTarget).get('website');
    setErrorMsg(null);
    // The phone is optional, but one that is typed must be a mobile number.
    // Nothing is sent and nothing typed is cleared when it is not.
    const phoneText = phone.trim();
    if (phoneText && !normalizeIsraeliMobile(phoneText).ok) return showPhoneError();

    setSubmitting(true);
    try {
      const res = await fetch('/api/club/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, firstName, phone: phoneText, website: honeypot }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        writeState({
          status: 'joined',
          ts: Date.now(),
          email: email.trim().toLowerCase(),
          token: typeof data.memberToken === 'string' ? data.memberToken : undefined,
        });
        // Capture a cart built before joining, now that the member is known.
        forceCartSync();
        trackLead();
        onJoined();
      } else if (data.message === POPUP_PHONE_ERROR) {
        showPhoneError();
      } else {
        setErrorMsg(data.message || FAILED_TEXT);
      }
    } catch {
      setErrorMsg(FAILED_TEXT);
    } finally {
      setSubmitting(false);
    }
  };

  const percent = offer.kind === 'sale' ? SALE.percent : COUPON_PERCENT;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
      {offer.kind === 'sale' && (
        <p className="text-center font-medium text-gray-700">
          מצטרפים למועדון החברים ושומעים ראשונים על מבצעים וספרים חדשים.
        </p>
      )}

      {/* Honeypot: off-screen (not display:none - some bots skip
          those). The data-* attributes tell password managers to
          leave it alone so a real signup is never silently dropped. */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        data-lpignore="true"
        data-1p-ignore="true"
        data-bwignore="true"
        data-form-type="other"
        className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden"
      />

      <Field label="המייל שלך">
        {(control) => (
          <input
            {...control}
            type="email"
            autoComplete="email"
            dir="ltr"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={INPUT}
          />
        )}
      </Field>
      <Field label="שם פרטי" isOptional>
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="given-name"
            maxLength={100}
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            className={INPUT}
          />
        )}
      </Field>
      <div className="rounded-xl border-2 border-ink bg-emerald-100 px-3 pb-3 pt-2.5">
        <Field label="גם בוואטסאפ?" isOptional hint={POPUP_PHONE_HINT} errors={isPhoneWrong ? [POPUP_PHONE_ERROR] : []}>
          {(control) => (
            <input
              {...control}
              ref={phoneInput}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              dir="ltr"
              maxLength={20}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setPhoneWrong(false);
              }}
              className={INPUT}
            />
          )}
        </Field>
      </div>

      {/* The empty box stays, so that a screen reader hears the text when it comes. */}
      <div role="alert" className="text-sm font-bold text-brick empty:absolute">
        {errorMsg}
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="btn-retro flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl border-2 border-ink bg-marker-pink-deep px-4 py-3 text-lg font-black text-white hover:bg-[#be185d] disabled:opacity-60"
      >
        <Gift aria-hidden className="h-5 w-5" />
        {submitting ? 'רק רגע...' : `לקבל ${percent}% הנחה`}
      </button>

      <p className="text-center text-[13px] leading-relaxed text-gray-600">{POPUP_CONSENT_TEXT}</p>

      <button
        type="button"
        onClick={onDismiss}
        className="min-h-11 w-full text-[15px] font-bold text-ink underline underline-offset-4 hover:text-ink-strong"
      >
        לא תודה
      </button>
    </form>
  );
}
