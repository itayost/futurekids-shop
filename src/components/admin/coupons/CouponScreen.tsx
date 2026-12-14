'use client';

import { useParams } from 'next/navigation';
import { COUPONS_PATH } from '@/lib/admin/path';
import type { Coupon } from '@/lib/coupons';
import { PageHeader } from '../PageHeader';
import { CouponsLoadState } from './CouponsLoadState';
import { useCoupons, useFreshNotice } from './CouponsProvider';

interface Props {
  title?: (coupon: Coupon) => string;
  back?: (coupon: Coupon) => { href: string; label: string };
  children: (coupon: Coupon, now: Date) => React.ReactNode;
}

const TO_COUPONS = { href: COUPONS_PATH, label: 'לקופונים' };

// The frame of a screen about one coupon: finds it by the id in the address.
export function CouponScreen({ title = ({ code }) => code, back, children }: Props) {
  const { id } = useParams<{ id: string }>();
  const { coupons, now, notice } = useCoupons();
  useFreshNotice();
  const coupon = coupons?.find((candidate) => candidate.id === id);
  // Right after deleting, this screen is still here for a moment.
  const missing = coupons && !coupon ? (notice ?? 'לא מצאנו את הקופון הזה') : null;

  return (
    <>
      <PageHeader title={coupon ? title(coupon) : (missing ?? 'קופון')} back={(coupon && back?.(coupon)) ?? TO_COUPONS} />
      <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0">
        <CouponsLoadState />
        {coupon && children(coupon, now)}
      </div>
    </>
  );
}
