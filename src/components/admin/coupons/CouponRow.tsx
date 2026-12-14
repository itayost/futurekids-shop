'use client';

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { conditionText, couponState, discountText, untilText, usedText } from '@/lib/admin/coupons';
import { couponPath } from '@/lib/admin/path';
import type { Coupon } from '@/lib/coupons';
import { Ltr } from '../Facts';
import { CouponSwitch } from './CouponSwitch';

interface Props {
  coupon: Coupon;
  now: Date;
  busy: boolean;
  onSwitch: (isOn: boolean) => void;
}

const joined = (...parts: string[]) => parts.filter(Boolean).join(', ');

export function CouponRow({ coupon, now, busy, onSwitch }: Props) {
  const state = couponState(coupon, now);
  const tone = state === 'over' ? 'text-quiet' : 'text-ink-strong';
  return (
    <li className="flex items-center">
      <Link href={couponPath(coupon.id)} className="flex min-w-0 flex-1 items-center gap-3 py-3 pe-2 ps-3.5 hover:bg-yellow-100">
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <span className={`text-lg font-black leading-snug ${tone}`}>
            <Ltr>{coupon.code}</Ltr>
          </span>
          <span className={`text-[15px] font-bold leading-normal ${tone}`}>{joined(discountText(coupon), conditionText(coupon))}</span>
          <span className="text-sm leading-normal text-quiet">{joined(usedText(coupon), untilText(coupon, now))}</span>
        </span>
        <ChevronLeft aria-hidden className="h-5 w-5 shrink-0 text-quiet" />
      </Link>
      <span className="flex w-[84px] shrink-0 justify-center">
        {state === 'over' ? (
          <span className="text-[15px] font-bold text-quiet">הסתיים</span>
        ) : (
          <CouponSwitch code={coupon.code} isOn={state === 'on'} busy={busy} onChange={onSwitch} />
        )}
      </span>
    </li>
  );
}
