'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Pencil, Trash2 } from 'lucide-react';
import { CouponFacts } from '@/components/admin/coupons/CouponFacts';
import { CouponScreen } from '@/components/admin/coupons/CouponScreen';
import { CouponStatus } from '@/components/admin/coupons/CouponStatus';
import { DeleteStep } from '@/components/admin/coupons/DeleteStep';
import { NOTE, SECOND, SHEET } from '@/components/admin/styles';
import { editCouponPath } from '@/lib/admin/path';
import { CLUB_COUPON_CODE } from '@/lib/club-popup';
import type { Coupon } from '@/lib/coupons';

function CouponDetails({ coupon, now }: { coupon: Coupon; now: Date }) {
  const [isDeleting, setIsDeleting] = useState(false);

  if (isDeleting) {
    return (
      <>
        <DeleteStep coupon={coupon} onKeep={() => setIsDeleting(false)} />
        <CouponFacts coupon={coupon} />
      </>
    );
  }

  return (
    <>
      <CouponStatus coupon={coupon} now={now} />
      {coupon.code === CLUB_COUPON_CODE && (
        <p className={NOTE}>הקוד הזה מובטח לכל המצטרפים למועדון, בחלון ההצטרפות ובמייל. אם הוא לא יעבוד, הם לא יקבלו את ההנחה.</p>
      )}
      <CouponFacts coupon={coupon} />
      <Link href={editCouponPath(coupon.id)} className={SECOND}>
        <Pencil aria-hidden className="h-5 w-5" />
        לערוך את הקופון
      </Link>
      <div className={SHEET}>
        <button
          type="button"
          onClick={() => setIsDeleting(true)}
          className="flex min-h-[60px] w-full items-center gap-3 px-3.5 py-3 text-start hover:bg-yellow-100"
        >
          <Trash2 aria-hidden className="h-[22px] w-[22px] shrink-0 text-brick" />
          <span className="flex-1">
            <span className="block font-bold text-brick">למחוק את הקופון</span>
            <span className="text-sm text-quiet">נשאל שוב לפני שמוחקים</span>
          </span>
        </button>
      </div>
    </>
  );
}

export default function CouponPage() {
  return <CouponScreen>{(coupon, now) => <CouponDetails key={coupon.id} coupon={coupon} now={now} />}</CouponScreen>;
}
