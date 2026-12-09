import { after } from 'next/server';
import { sendOrderPurchaseEvent } from '@/lib/purchase-event';
import { incrementCouponUsageForOrder } from '@/lib/coupon-usage';
import { clearMemberCartForOrder } from '@/lib/member-cart';
import { convertCartSequencesForOrder } from '@/lib/cart-sequence/convert';
import { describeError } from '@/lib/cart-sequence/redact';

// Everything that follows an order turning PAID. Called only by the request
// that won the PENDING -> PAID transition, so each runs exactly once per order.
// Non-blocking: none of these may delay or fail the buyer's confirmation.
export function onOrderPaid(orderId: string, source: 'verify' | 'ipn'): void {
  sendOrderPurchaseEvent(orderId).catch((err: unknown) =>
    console.error(`Meta CAPI failed (${source}):`, err)
  );

  incrementCouponUsageForOrder(orderId).catch((err: unknown) =>
    console.error(`Coupon usage bump failed (${source}):`, err)
  );

  clearMemberCartForOrder(orderId).catch((err: unknown) =>
    console.error(`Member cart cleanup failed (${source}):`, err)
  );

  // after() keeps the function alive until the reminders are stopped,
  // instead of cutting the work off when the response returns.
  after(() =>
    convertCartSequencesForOrder(orderId).catch((err: unknown) =>
      console.error(`WhatsApp reminder stop failed (${source}):`, describeError(err))
    )
  );
}
