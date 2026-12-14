'use client';

import { useRouter } from 'next/navigation';
import { TicketPercent } from 'lucide-react';
import { CouponForm } from '@/components/admin/coupons/CouponForm';
import { useCoupons, useFreshNotice } from '@/components/admin/coupons/CouponsProvider';
import { PageHeader } from '@/components/admin/PageHeader';
import type { CouponTerms, TermsForm } from '@/lib/admin/coupons';
import { COUPONS_PATH } from '@/lib/admin/path';

const EMPTY: TermsForm = { discount_type: 'percent', discount_value: '', min_subtotal: '', max_uses: '', expires_at: '' };

export default function NewCouponPage() {
  const { create } = useCoupons();
  const router = useRouter();
  useFreshNotice();

  const save = async (code: string, terms: CouponTerms) => {
    const isCreated = await create(code, terms);
    if (isCreated) router.push(COUPONS_PATH);
    return isCreated;
  };

  return (
    <>
      <PageHeader title="קופון חדש" back={{ href: COUPONS_PATH, label: 'לקופונים' }} />
      <div className="mx-auto max-w-2xl px-4 pt-5 md:px-0">
        <CouponForm initial={EMPTY} submitLabel="ליצור את הקופון" icon={TicketPercent} onSave={save} />
      </div>
    </>
  );
}
