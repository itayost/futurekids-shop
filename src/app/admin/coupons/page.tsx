'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import { CouponList } from '@/components/admin/coupons/CouponList';
import { CouponsLoadState } from '@/components/admin/coupons/CouponsLoadState';
import { useCoupons } from '@/components/admin/coupons/CouponsProvider';
import { NOTE, PRIMARY } from '@/components/admin/styles';
import { Toast } from '@/components/admin/Toast';
import { NEW_COUPON_PATH } from '@/lib/admin/path';
import { isSaleActive, SALE } from '@/lib/sale';

export default function CouponsPage() {
  const { coupons, now, notice, setNotice } = useCoupons();

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0 md:pt-7">
      <Toast text={notice} onClose={() => setNotice(null)} />
      <Link href={NEW_COUPON_PATH} className={PRIMARY}>
        <Plus aria-hidden className="h-5 w-5" />
        קופון חדש
      </Link>
      {isSaleActive(now.getTime()) && (
        <p className={NOTE}>
          מבצע {SALE.name} פועל עכשיו. בזמן מבצע אף קופון לא עובד, וכשהוא ייגמר הקופונים יחזרו לעבוד מעצמם.
        </p>
      )}
      <CouponsLoadState />
      {coupons?.length === 0 && <p className="leading-normal">אין עדיין קופונים.</p>}
      {coupons && coupons.length > 0 && <CouponList coupons={coupons} now={now} />}
    </div>
  );
}
