'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle, Clock, Home, Mail, Loader2, RefreshCw } from 'lucide-react';
import { trackPurchase } from '@/lib/pixel';
import { CART_STORAGE_KEY } from '@/lib/cart-sync';
import { priceCart } from '@/lib/cart-pricing';
import { CartItem } from '@/types';
import { trackingAllowed } from '@/lib/consent';
import { parseOrderSummary, purchaseEcommerce } from '@/lib/tracking/purchase';
import { claimPurchaseOnServer, reportPurchaseOnce } from '@/lib/tracking/report-purchase';
import { pushEcommerce } from '@/lib/tracking/data-layer';
import { takeUserData } from '@/lib/tracking/user-data';
import { usePaymentReturn } from '@/components/payment/usePaymentReturn';
import { useCart } from '@/components/CartProvider';

function LoadingFallback() {
  return (
    <div className="bg-gray-50 min-h-screen flex items-center justify-center p-6">
      <div className="bg-white border-4 border-[#545454] rounded-3xl p-12 hard-shadow text-center max-w-lg">
        <Loader2 className="w-16 h-16 mx-auto text-pink-500 animate-spin mb-6" />
        <h1 className="text-2xl font-black text-[#545454] mb-4">טוען...</h1>
      </div>
    </div>
  );
}

// The server confirms the order only once iCount shows its receipt. iCount
// issues it as it sends the buyer back, so a few short retries cover a receipt
// that lands a moment after the buyer does.
const VERIFY_ATTEMPTS = 5;
const VERIFY_RETRY_MS = 2000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type VerifyOutcome = { kind: 'paid'; order: unknown } | { kind: 'retry' } | { kind: 'failed' };

// One ask of the verify route. Only a definite answer about this order (not
// found, no longer payable) is a failure; a dropped connection, a server error
// page or "no receipt yet" just means ask again.
async function askVerify(orderId: string): Promise<VerifyOutcome> {
  try {
    const response = await fetch('/api/payment/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId }),
    });
    const result = await response.json().catch(() => null);
    if (response.ok && result?.success) return { kind: 'paid', order: result.order };
    if (response.status === 400 || response.status === 404) return { kind: 'failed' };
    return { kind: 'retry' };
  } catch {
    return { kind: 'retry' };
  }
}

function PaymentSuccessContent() {
  // From the cookie set on the way back from iCount; the URL is kept clean.
  const paymentReturn = usePaymentReturn();
  const { clearCart } = useCart();
  const orderId = paymentReturn?.get('orderId') ?? null;

  const [isVerifying, setIsVerifying] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bumped by the "check again" button to run the verification once more.
  const [round, setRound] = useState(0);

  // Back from iCount without our order id: nothing to verify.
  const missingOrderId = paymentReturn !== null && !orderId;

  useEffect(() => {
    if (!paymentReturn || !orderId) return;

    let cancelled = false;

    const onConfirmed = (summary: unknown) => {
      // GA4 purchase from the server's record of the order, once per order:
      // not again on a refresh, and not from a second browser a payment app
      // brought the buyer back in (see report-purchase).
      const order = parseOrderSummary(summary);
      const userData = takeUserData(orderId);
      if (order && trackingAllowed()) {
        void reportPurchaseOnce(order.id, {
          storage: localStorage,
          claimOnServer: claimPurchaseOnServer,
          wait,
          push: () => pushEcommerce('purchase', purchaseEcommerce(order), { userData }),
        });
      }

      // Fire Meta Pixel Purchase event (before clearing cart)
      const cartData = localStorage.getItem(CART_STORAGE_KEY);
      if (cartData) {
        try {
          const cartItems: CartItem[] = JSON.parse(cartData);
          trackPurchase({
            event_id: orderId,
            content_ids: cartItems.map((i) => i.productId),
            num_items: cartItems.reduce((sum, i) => sum + i.quantity, 0),
            value: priceCart(cartItems, Date.now()).total,
          });
        } catch { /* ignore parse errors */ }
      }

      // Empty the cart through the provider, never by deleting its
      // storage behind its back: the provider still holds the bought
      // items and has a member snapshot sync pending for them, which
      // would re-save the cart the payment just deleted on the server,
      // and the buyer would get a reminder for it the next day. Emptying
      // it syncs an empty cart instead, which deletes the snapshot.
      clearCart();
    };

    const verifyPayment = async () => {
      for (let attempt = 1; attempt <= VERIFY_ATTEMPTS; attempt++) {
        const outcome = await askVerify(orderId);
        if (cancelled) return;

        if (outcome.kind === 'paid') {
          onConfirmed(outcome.order);
          setIsVerifying(false);
          return;
        }
        if (outcome.kind === 'failed') {
          setError('אירעה שגיאה באימות התשלום');
          setIsVerifying(false);
          return;
        }
        if (attempt < VERIFY_ATTEMPTS) await wait(VERIFY_RETRY_MS);
        if (cancelled) return;
      }
      // Not confirmed yet: the order stays open and nothing is tracked or cleared.
      setPending(true);
      setIsVerifying(false);
    };

    verifyPayment();
    return () => {
      cancelled = true;
    };
  }, [paymentReturn, orderId, clearCart, round]);

  const checkAgain = () => {
    setPending(false);
    setError(null);
    setIsVerifying(true);
    setRound((r) => r + 1);
  };

  const shownError = missingOrderId ? 'מספר הזמנה חסר' : error;

  if (isVerifying && !missingOrderId) {
    return (
      <div className="bg-gray-50 min-h-screen flex items-center justify-center p-6">
        <div className="bg-white border-4 border-[#545454] rounded-3xl p-12 hard-shadow text-center max-w-lg">
          <Loader2 className="w-16 h-16 mx-auto text-pink-500 animate-spin mb-6" />
          <h1 className="text-2xl font-black text-[#545454] mb-4">מאמת את התשלום...</h1>
          <p className="text-gray-600">אנא המתינו רגע</p>
        </div>
      </div>
    );
  }

  if (pending) {
    return (
      <div className="bg-amber-50 min-h-screen flex items-center justify-center p-6">
        <div className="bg-white border-4 border-[#545454] rounded-3xl p-12 hard-shadow text-center max-w-lg">
          <div className="w-24 h-24 bg-amber-100 border-4 border-[#545454] rounded-full flex items-center justify-center mx-auto mb-8">
            <Clock className="w-12 h-12 text-amber-600" strokeWidth={3} />
          </div>
          <h1 className="text-3xl font-black text-[#545454] mb-4">התשלום בבדיקה</h1>
          <p className="text-lg text-gray-700 mb-4 leading-relaxed">
            עוד לא קיבלנו מחברת הסליקה אישור על החיוב.
          </p>
          <p className="text-gray-600 mb-8 leading-relaxed">
            אם חויבתם, אין צורך לשלם שוב. כתבו לנו ל-
            <a href="mailto:hello@kidcode.org.il" dir="ltr" className="font-bold underline">
              hello@kidcode.org.il
            </a>{' '}
            ונאשר את ההזמנה.
          </p>
          <button
            type="button"
            onClick={checkAgain}
            className="btn-retro inline-flex items-center justify-center gap-2 bg-pink-500 text-white px-8 py-4 rounded-xl font-black text-lg border-2 border-[#545454] hover:bg-pink-600 w-full"
          >
            <RefreshCw className="w-5 h-5" />
            לבדוק שוב
          </button>
        </div>
      </div>
    );
  }

  if (shownError) {
    return (
      <div className="bg-red-50 min-h-screen flex items-center justify-center p-6">
        <div className="bg-white border-4 border-[#545454] rounded-3xl p-12 hard-shadow text-center max-w-lg">
          <div className="w-24 h-24 bg-red-100 border-4 border-[#545454] rounded-full flex items-center justify-center mx-auto mb-8">
            <span className="text-4xl">❌</span>
          </div>
          <h1 className="text-3xl font-black text-[#545454] mb-4">שגיאה</h1>
          <p className="text-lg text-gray-700 mb-8">{shownError}</p>
          <Link
            href="/"
            className="btn-retro inline-flex items-center justify-center gap-2 bg-pink-500 text-white px-8 py-4 rounded-xl font-black text-lg border-2 border-[#545454] hover:bg-pink-600"
          >
            <Home className="w-5 h-5" />
            חזרה לחנות
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-emerald-50 min-h-screen flex items-center justify-center p-6">
      <div className="bg-white border-4 border-[#545454] rounded-3xl p-12 hard-shadow text-center max-w-lg">
        <div className="w-24 h-24 bg-emerald-100 border-4 border-[#545454] rounded-full flex items-center justify-center mx-auto mb-8">
          <CheckCircle className="w-12 h-12 text-emerald-600" strokeWidth={3} />
        </div>

        <h1 className="text-4xl font-black text-[#545454] mb-4">התשלום הושלם!</h1>

        <p className="text-xl text-gray-700 mb-8 leading-relaxed">
          תודה רבה על הרכישה! הספרים שלכם בדרך אליכם.
        </p>

        <div className="bg-gray-50 border-2 border-[#545454] rounded-xl p-6 mb-8">
          <div className="flex items-center justify-center gap-2 text-gray-600 mb-2">
            <Mail className="w-5 h-5" />
            <span className="font-medium">חשבונית נשלחה למייל</span>
          </div>
          <p className="text-sm text-gray-500">
            בדקו את תיבת הדואר הנכנס (כולל ספאם) לחשבונית ופרטי המשלוח
          </p>
          {orderId && (
            <p className="text-xs text-gray-400 mt-2">
              מספר הזמנה: {orderId.slice(0, 8)}...
            </p>
          )}
        </div>

        <Link
          href="/"
          className="btn-retro inline-flex items-center justify-center gap-2 bg-pink-500 text-white px-8 py-4 rounded-xl font-black text-lg border-2 border-[#545454] hover:bg-pink-600 w-full"
        >
          <Home className="w-5 h-5" />
          חזרה לחנות
        </Link>
      </div>
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <Suspense fallback={<LoadingFallback />}>
      <PaymentSuccessContent />
    </Suspense>
  );
}
