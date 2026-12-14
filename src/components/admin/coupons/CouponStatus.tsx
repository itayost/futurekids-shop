'use client';

import { couponState, type CouponState } from '@/lib/admin/coupons';
import { isExpired, type Coupon } from '@/lib/coupons';
import { ERROR } from '../styles';
import { useAction } from '../useAction';
import { CouponSwitch } from './CouponSwitch';
import { useCoupons } from './CouponsProvider';

const TITLE: Record<CouponState, string> = { on: 'הקופון פועל', off: 'הקופון כבוי', over: 'הקופון הסתיים' };

function explain(coupon: Coupon, state: CouponState, now: Date): string {
  if (state === 'on') return 'מכבים כדי לעצור אותו לזמן מה.';
  if (state === 'off') return 'הוא לא עובד בקופה עד שמדליקים אותו שוב.';
  return isExpired(coupon, now)
    ? 'היום האחרון שלו עבר. כדי שיעבוד שוב, עורכים את התאריך.'
    : 'כל השימושים נוצלו. כדי שיעבוד שוב, עורכים את מספר השימושים.';
}

export function CouponStatus({ coupon, now }: { coupon: Coupon; now: Date }) {
  const { setActive } = useCoupons();
  const { busy, failed, run } = useAction();
  const state = couponState(coupon, now);

  return (
    <>
      {failed && (
        <p role="alert" className={ERROR}>
          השינוי לא נשמר. כדאי לנסות שוב.
        </p>
      )}
      <div className="flex items-center gap-3 rounded-[14px] border-2 border-ink bg-white px-3.5 py-2">
        <div className="min-w-0 flex-1 py-1.5">
          <p className="text-[17px] font-black leading-snug text-ink-strong">{TITLE[state]}</p>
          <p className="text-[15px] leading-normal">{explain(coupon, state, now)}</p>
        </div>
        {state !== 'over' && (
          <CouponSwitch code={coupon.code} isOn={state === 'on'} busy={busy} onChange={(isOn) => void run(() => setActive(coupon, isOn))} />
        )}
      </div>
    </>
  );
}
