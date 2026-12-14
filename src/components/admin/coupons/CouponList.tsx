'use client';

import { useState } from 'react';
import type { Coupon } from '@/lib/coupons';
import { ERROR, SHEET } from '../styles';
import { useAction } from '../useAction';
import { CouponRow } from './CouponRow';
import { useCoupons } from './CouponsProvider';

export function CouponList({ coupons, now }: { coupons: Coupon[]; now: Date }) {
  const { setActive, setNotice } = useCoupons();
  const { busy, failed, run } = useAction();
  const [switching, setSwitching] = useState<string | null>(null);

  const change = (coupon: Coupon) => (isOn: boolean) => {
    if (busy) return;
    setSwitching(coupon.id);
    setNotice(null);
    void run(() => setActive(coupon, isOn));
  };

  return (
    <>
      {failed && (
        <p role="alert" className={ERROR}>
          השינוי לא נשמר. כדאי לנסות שוב.
        </p>
      )}
      <ul aria-label="קופונים" className={SHEET}>
        {coupons.map((coupon) => (
          <CouponRow key={coupon.id} coupon={coupon} now={now} busy={busy && switching === coupon.id} onSwitch={change(coupon)} />
        ))}
      </ul>
      <p className="text-[15px] leading-normal">קופון כבוי לא עובד בקופה. אפשר להדליק אותו שוב בכל רגע.</p>
    </>
  );
}
