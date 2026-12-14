import { discountText, limitsText, readTerms, type TermsForm } from '@/lib/admin/coupons';
import { Ltr } from '../Facts';

// The coupon in one sentence while it is typed, to catch a slip before
// customers do. `code` is null until it is one that can be used.
export function CouponSummary({ code, form }: { code: string | null; form: TermsForm }) {
  const read = readTerms(form);
  return (
    <section className="rounded-[14px] border-2 border-ink bg-pink-wash px-4 py-3.5">
      <h2 id="coupon-summary" className="font-black text-ink-strong">
        מה הלקוחות יקבלו
      </h2>
      <p role="status" aria-labelledby="coupon-summary" className="leading-normal">
        {code && read.ok ? (
          <>
            {discountText(read.terms)} עם הקוד <Ltr>{code}</Ltr>
            {limitsText(read.terms)}.
          </>
        ) : (
          'ממלאים קוד והנחה, וכאן יופיע משפט אחד שמסכם את הקופון.'
        )}
      </p>
    </section>
  );
}
