import { amountText, conditionText, fullDay, timesText } from '@/lib/admin/coupons';
import type { Coupon } from '@/lib/coupons';
import { israelDay } from '@/lib/israel-time';
import { Facts } from '../Facts';

function usesText({ used_count: used, max_uses: most }: Coupon): string {
  if (used === 0) return most === null ? 'עוד לא' : `עוד לא, אפשר ${timesText(most)}`;
  return most === null ? timesText(used) : `${timesText(used)} מתוך ${most}`;
}

export function CouponFacts({ coupon }: { coupon: Coupon }) {
  const condition = conditionText(coupon);
  return (
    <Facts
      facts={[
        { name: 'הנחה', value: amountText(coupon) },
        { name: 'תנאי', value: condition && `בהזמנה ${condition}` },
        { name: 'נוצל', value: usesText(coupon) },
        { name: 'עד', value: coupon.expires_at && `${fullDay(israelDay(new Date(coupon.expires_at)))}, כולל` },
      ]}
    />
  );
}
