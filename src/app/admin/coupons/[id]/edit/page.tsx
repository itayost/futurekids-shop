'use client';

import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { CouponForm } from '@/components/admin/coupons/CouponForm';
import { CouponScreen } from '@/components/admin/coupons/CouponScreen';
import { useCoupons } from '@/components/admin/coupons/CouponsProvider';
import { formOf, type CouponTerms } from '@/lib/admin/coupons';
import { COUPONS_PATH, couponPath } from '@/lib/admin/path';
import type { Coupon } from '@/lib/coupons';

export default function EditCouponPage() {
  const { edit } = useCoupons();
  const router = useRouter();

  const save = (coupon: Coupon) => async (_code: string, terms: CouponTerms) => {
    await edit(coupon, terms);
    router.push(COUPONS_PATH);
    return true;
  };

  return (
    <CouponScreen title={({ code }) => `עריכת ${code}`} back={({ id }) => ({ href: couponPath(id), label: 'לפרטי הקופון' })}>
      {(coupon) => (
        <CouponForm code={coupon.code} initial={formOf(coupon)} submitLabel="לשמור" icon={Check} onSave={save(coupon)} />
      )}
    </CouponScreen>
  );
}
