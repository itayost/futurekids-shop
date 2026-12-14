'use client';

import { useState } from 'react';
import { flushSync } from 'react-dom';
import type { LucideIcon } from 'lucide-react';
import { readCode, readTerms, type CouponTerms, type ReadCode, type TermsErrors, type TermsForm } from '@/lib/admin/coupons';
import { israelDay } from '@/lib/israel-time';
import { ERROR, PRIMARY } from '../styles';
import { useAction } from '../useAction';
import { CouponSummary } from './CouponSummary';
import { DiscountType } from './DiscountType';
import { FormField } from '../FormField';

interface Props {
  // The code of a coupon that exists, which cannot be changed.
  code?: string;
  initial: TermsForm;
  submitLabel: string;
  icon: LucideIcon;
  // Answers false when the code is taken, and throws when nothing was saved.
  onSave: (code: string, terms: CouponTerms) => Promise<boolean>;
}

type Errors = TermsErrors & { code?: string };

// From the top of the form down, to go to the first mistake.
const FIELDS = ['code', 'discount_value', 'min_subtotal', 'max_uses', 'expires_at'] as const;

export function CouponForm({ code: fixedCode, initial, submitLabel, icon: Icon, onSave }: Props) {
  const [typedCode, setTypedCode] = useState('');
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const { busy, failed, run } = useAction();
  // The rules for a code are for new ones: older coupons may break them.
  const code: ReadCode = fixedCode ? { ok: true, code: fixedCode } : readCode(typedCode);

  const setTerm = (field: keyof TermsForm) => (value: string) => {
    setForm({ ...form, [field]: value });
    setErrors({ ...errors, [field]: undefined });
  };

  const report = (element: HTMLFormElement, found: Errors) => {
    // Drawn first, so that the field is read out together with its error.
    flushSync(() => setErrors(found));
    const first = FIELDS.find((field) => found[field]);
    if (first) (element.elements.namedItem(first) as HTMLElement | null)?.focus();
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const read = readTerms(form);
    // A new coupon that is already over is a slip. One that exists may stay so.
    const isPast = !fixedCode && form.expires_at !== '' && form.expires_at < israelDay(new Date());
    if (!code.ok || !read.ok || isPast) {
      report(element, {
        ...(isPast && { expires_at: 'התאריך הזה כבר עבר' }),
        ...(!read.ok && read.errors),
        ...(!code.ok && { code: code.error }),
      });
      return;
    }
    void run(async () => {
      if (!(await onSave(code.code, read.terms))) report(element, { code: 'כבר יש קופון עם הקוד הזה' });
    });
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      {!fixedCode && (
        <FormField
          label="הקוד שהלקוחות מקלידים"
          name="code"
          dir="ltr"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="uppercase"
          hint="באנגלית ובמספרים, בלי רווחים"
          value={typedCode}
          error={errors.code}
          onChange={(value) => {
            setTypedCode(value);
            setErrors({ ...errors, code: undefined });
          }}
        />
      )}
      <DiscountType value={form.discount_type} onChange={setTerm('discount_type')} />
      <FormField
        label={form.discount_type === 'percent' ? 'כמה אחוזים' : 'כמה שקלים'}
        name="discount_value"
        inputMode="decimal"
        autoComplete="off"
        value={form.discount_value}
        error={errors.discount_value}
        onChange={setTerm('discount_value')}
      />
      <fieldset className="flex flex-col gap-4">
        <legend className="pb-2.5 text-lg font-black text-ink-strong">הגבלות, לא חובה</legend>
        <FormField
          label="רק מעל סכום של"
          name="min_subtotal"
          inputMode="decimal"
          autoComplete="off"
          hint="בשקלים, לפני משלוח"
          value={form.min_subtotal}
          error={errors.min_subtotal}
          onChange={setTerm('min_subtotal')}
        />
        <FormField
          label="כמה פעמים אפשר להשתמש"
          name="max_uses"
          inputMode="numeric"
          autoComplete="off"
          hint="ריק: בלי הגבלה"
          value={form.max_uses}
          error={errors.max_uses}
          onChange={setTerm('max_uses')}
        />
        <FormField
          label="עד תאריך"
          name="expires_at"
          type="date"
          hint="כולל היום הזה, עד חצות"
          value={form.expires_at}
          error={errors.expires_at}
          onChange={setTerm('expires_at')}
        />
      </fieldset>
      <CouponSummary code={code.ok ? code.code : null} form={form} />
      {failed && (
        <p role="alert" className={ERROR}>
          הקופון לא נשמר. כדאי לנסות שוב.
        </p>
      )}
      <button type="submit" disabled={busy} className={PRIMARY}>
        <Icon aria-hidden className="h-5 w-5" />
        {submitLabel}
      </button>
    </form>
  );
}
