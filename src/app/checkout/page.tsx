'use client';

import { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, Lock, ShoppingBag, Gift, Truck, MapPin } from 'lucide-react';
import { useCart } from '@/components/CartProvider';
import PickupPointSelector from '@/components/PickupPointSelector';
import CouponField from '@/components/CouponField';
import { PickupPoint } from '@/types';
import { trackInitiateCheckout, getFbCookies } from '@/lib/pixel';
import { FREE_SHIPPING_FROM, SHIPPING_COSTS, shippingCostFor, type ShippingMethod } from '@/lib/shipping';
import { getProductById } from '@/lib/products';
import { preorderShippingNote } from '@/lib/preorder';
import { usePriceMoment } from '@/components/sale/usePriceMoment';
import { SALE, isSaleActive } from '@/lib/sale';
import { isCouponExcluded } from '@/lib/promo';
import { SalePrice } from '@/components/sale/SalePrice';
import { SaleSavings } from '@/components/sale/SaleSavings';
import { normalizeCode } from '@/lib/coupons';
import { cartEcommerce } from '@/lib/tracking/ga4';
import { pushEcommerce } from '@/lib/tracking/data-layer';
import { parseUserData, saveUserData, type UserData } from '@/lib/tracking/user-data';
import { rememberCheckoutStarted } from '@/lib/tracking/purchase';
import { userDataAllowed } from '@/lib/consent';
import { CHECKOUT_CONSENT_TEXT } from '@/lib/whatsapp/consent-text';

type ShippingOption = ShippingMethod;

const SHIPPING_OPTIONS = {
  'pickup-point': { label: 'נקודות איסוף', icon: MapPin },
  delivery: { label: 'משלוח עד הבית', icon: Truck },
};

// shipping_tier values reported to GA4.
const SHIPPING_TIER: Record<ShippingOption, string> = {
  'pickup-point': 'pickup_point',
  delivery: 'home_delivery',
};

export default function CheckoutPage() {
  const router = useRouter();
  const { items, subtotal, bundleDiscount, bundleName, hasBundle, total, saleSavings } = useCart();
  const moment = usePriceMoment();
  const saleActive = isSaleActive(moment);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shippingMethod, setShippingMethod] = useState<ShippingOption>('pickup-point');
  const [selectedPickupPoint, setSelectedPickupPoint] = useState<PickupPoint | null>(null);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    city: '',
    street: '',
    houseNumber: '',
    apartment: '',
    waReminderConsent: true,
  });
  const [couponInput, setCouponInput] = useState('');
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [couponApplied, setCouponApplied] = useState(false);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  // The server's total when it differed from the one shown, kept only while the
  // cart and shipping still produce the total it answered.
  const [serverQuote, setServerQuote] = useState<{ shown: number; total: number } | null>(null);

  // Free shipping is earned by the products after every discount, coupon
  // included, exactly as the checkout API measures it.
  const productsAfterCoupon = total - couponDiscount;
  const shippingCost = shippingCostFor(shippingMethod, productsAfterCoupon);
  // The coupon is what put the order under the threshold; say so, or the
  // total going up when a coupon is applied looks like a mistake.
  const couponCostFreeShipping =
    couponDiscount > 0 && shippingCost > 0 && shippingCostFor(shippingMethod, total) === 0;
  const hasCouponExcludedItem = items.some((item) => {
    const product = getProductById(item.productId);
    return product ? isCouponExcluded(product, moment) : false;
  });
  const shippingNote = preorderShippingNote(items.map((item) => item.productId));
  // A coupon applied before the sale started no longer counts once it is on.
  const activeCoupon = saleActive ? 0 : couponDiscount;
  const shownTotal = total + shippingCost - activeCoupon;
  const finalTotal = serverQuote?.shown === shownTotal ? serverQuote.total : shownTotal;

  // begin_checkout once the cart is known. On a direct load the cart arrives
  // from localStorage a moment after mount, so this waits for it.
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (checkoutTracked.current || items.length === 0) return;
    checkoutTracked.current = true;
    pushEcommerce('begin_checkout', { ...cartEcommerce(items, { discount: bundleDiscount }), coupon: '' });
  }, [items, bundleDiscount]);

  // Track InitiateCheckout on page load
  useEffect(() => {
    if (items.length > 0) {
      trackInitiateCheckout({
        content_ids: items.map((i) => i.productId),
        num_items: items.reduce((sum, i) => sum + i.quantity, 0),
        value: finalTotal,
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const applyCoupon = async () => {
    setCouponMsg(null);
    const res = await fetch('/api/coupons/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: couponInput,
        items: items.map((item) => ({ productId: item.productId, quantity: item.quantity })),
      }),
    });
    const data = await res.json();
    if (data.valid) {
      setCouponDiscount(data.discount);
      setCouponApplied(true);
    } else {
      setCouponDiscount(0);
      setCouponApplied(false);
    }
    setCouponMsg(data.message);
  };

  // The order is created and the shipping method is final, so report the
  // shipping and payment steps, then leave for iCount once GTM has sent them.
  // The card is entered on iCount's page, hence a fixed payment type.
  const trackPaymentStep = (paymentUrl: string, userData: UserData | null) => {
    const coupon = activeCoupon > 0 ? { coupon: normalizeCode(couponInput) } : {};
    const ecommerce = { ...cartEcommerce(items, { discount: bundleDiscount + activeCoupon }), ...coupon };
    pushEcommerce('add_shipping_info', { ...ecommerce, shipping_tier: SHIPPING_TIER[shippingMethod] });
    const onDone = () => {
      window.location.href = paymentUrl;
    };
    pushEcommerce('add_payment_info', { ...ecommerce, payment_type: 'credit_card' }, { onDone, userData });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    // Validate pickup point selection
    if (shippingMethod === 'pickup-point' && !selectedPickupPoint) {
      setError('יש לבחור נקודת איסוף');
      setIsSubmitting(false);
      return;
    }

    try {
      // Prepare address data based on shipping method
      const addressData = shippingMethod === 'pickup-point' && selectedPickupPoint
        ? {
            city: selectedPickupPoint.city,
            address: `${selectedPickupPoint.name} - ${selectedPickupPoint.street} ${selectedPickupPoint.house}`,
            pickupPointCode: selectedPickupPoint.code,
            pickupPointName: selectedPickupPoint.name,
          }
        : {
            city: formData.city,
            street: formData.street,
            houseNumber: formData.houseNumber,
            apartment: formData.apartment || undefined,
          };

      // Read Meta cookies for CAPI attribution
      const { fbc, fbp } = getFbCookies();

      // Call checkout API - creates order and returns payment page URL
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          firstName: formData.firstName,
          lastName: formData.lastName,
          email: formData.email,
          phone: formData.phone,
          waReminderConsent: formData.waReminderConsent,
          ...addressData,
          items: items.map((item) => ({
            productId: item.productId,
            name: item.name,
            price: item.price,
            quantity: item.quantity,
          })),
          couponCode: couponApplied && !saleActive ? couponInput : undefined,
          expectedTotal: finalTotal,
          shippingMethod,
          fbc,
          fbp,
        }),
      });

      const result = await response.json();

      // Coupon became invalid between preview and submit — drop it, show the
      // updated price, and let the customer confirm rather than silently charging more.
      if (result.couponRejected) {
        setCouponApplied(false);
        setCouponDiscount(0);
        setCouponMsg(result.message || 'הקופון כבר אינו בתוקף');
        setError('הקופון כבר אינו בתוקף. הסכום עודכן — אנא בדקו ונסו שוב.');
        setIsSubmitting(false);
        return;
      }

      // The shown price is out of date (a tab open across the start or end of a
      // sale, or a wrong device clock). Say so before charging a different amount.
      if (result.priceChanged) {
        setServerQuote({ shown: shownTotal, total: result.total });
        setError(`הסכום לתשלום עודכן ל-₪${result.total}. לחיצה נוספת תמשיך לתשלום בסכום הזה.`);
        setIsSubmitting(false);
        return;
      }

      if (!response.ok) {
        throw new Error(result.error || 'Failed to create order');
      }

      // Redirect to iCount payment page
      if (result.paymentUrl) {
        const userData = parseUserData(result.userData);
        if (userData && userDataAllowed()) saveUserData(result.orderId, userData);
        // So this browser, not one a payment app opens, reports the purchase.
        try {
          rememberCheckoutStarted(String(result.orderId), localStorage);
        } catch {
          // Storage blocked: another browser may then report it instead.
        }
        trackPaymentStep(result.paymentUrl, userData);
      } else {
        // Fallback if no payment URL (shouldn't happen)
        router.push('/success');
      }
    } catch (err) {
      console.error('Error submitting order:', err);
      setError(err instanceof Error ? err.message : 'אירעה שגיאה בשליחת ההזמנה. אנא נסו שוב.');
      setIsSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="bg-gray-50 min-h-screen flex items-center justify-center p-6">
        <div className="bg-white border-4 border-[#545454] rounded-2xl p-12 hard-shadow text-center max-w-md">
          <ShoppingBag className="w-16 h-16 mx-auto text-gray-300 mb-4" />
          <h1 className="text-2xl font-black mb-4">הסל ריק</h1>
          <p className="text-gray-600 mb-6">הוסיפו ספרים לסל כדי להמשיך לתשלום</p>
          <Link
            href="/"
            className="btn-retro inline-block bg-pink-500 text-white px-8 py-3 rounded-xl font-bold border-2 border-[#545454] hover:bg-pink-600"
          >
            חזרה לחנות
          </Link>
        </div>
      </div>
    );
  }

  // Rendered once per layout: inside the details card on desktop, under the
  // order summary on mobile. On mobile the button sits outside the form, so
  // it is tied to it by id.
  const paySection = (
    <>
      {error && (
        <div className="bg-red-50 border-2 border-red-500 rounded-xl p-4 text-red-700 font-bold text-center">
          {error}
        </div>
      )}

      <button
        type="submit"
        form="checkout-form"
        disabled={isSubmitting}
        className="btn-retro bg-pink-500 text-white text-xl w-full py-4 rounded-xl font-black border-2 border-[#545454] hover:bg-pink-600 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isSubmitting ? 'מעבר לתשלום...' : 'המשך לתשלום מאובטח'}
      </button>

      <div className="flex items-center justify-center gap-2 text-sm text-gray-500">
        <Lock className="w-4 h-4" />
        תועברו לדף תשלום מאובטח | החשבונית תישלח למייל
      </div>
    </>
  );

  return (
    <div className="bg-gray-50 min-h-screen py-10">
      <div className="container mx-auto px-6 max-w-5xl">
        <Link
          href="/"
          className="inline-flex items-center gap-2 font-bold text-gray-600 mb-8 hover:text-[#545454]"
        >
          <ChevronLeft className="w-5 h-5" />
          חזרה לחנות
        </Link>

        <div className="flex flex-col lg:flex-row gap-10">
          {/* Form Section */}
          <div className="lg:w-2/3 space-y-6">
            {/* Shipping Selection */}
            <div className="bg-white border-4 border-[#545454] rounded-2xl p-8 hard-shadow">
              <h2 className="text-3xl font-black mb-6 flex items-center gap-3">
                <span className="bg-[#545454] text-white w-10 h-10 rounded-full flex items-center justify-center text-lg">
                  1
                </span>
                אופן קבלת ההזמנה
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(Object.entries(SHIPPING_OPTIONS) as [ShippingOption, typeof SHIPPING_OPTIONS['pickup-point']][]).map(([key, option]) => {
                  const Icon = option.icon;
                  const isSelected = shippingMethod === key;
                  const isFree = shippingCostFor(key, productsAfterCoupon) === 0;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setShippingMethod(key)}
                      className={`p-6 rounded-xl border-4 transition-all text-right ${
                        isSelected
                          ? 'border-pink-500 bg-pink-50'
                          : 'border-gray-200 bg-gray-50 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
                          isSelected ? 'bg-pink-500 text-white' : 'bg-gray-200 text-gray-500'
                        }`}>
                          <Icon className="w-6 h-6" />
                        </div>
                        <div>
                          <p className="font-black text-lg">{option.label}</p>
                          {isFree ? (
                            <p className={`flex items-baseline gap-1.5 font-bold ${isSelected ? 'text-emerald-600' : 'text-gray-500'}`}>
                              חינם
                              <span className="sr-only">במקום</span>
                              <s className="text-sm font-bold text-[#767676] decoration-2">₪{SHIPPING_COSTS[key]}</s>
                            </p>
                          ) : (
                            <>
                              <p className={`font-bold ${isSelected ? 'text-pink-500' : 'text-gray-500'}`}>
                                ₪{SHIPPING_COSTS[key]}
                              </p>
                              <p className="text-xs font-bold text-[#767676]">
                                חינם ברכישה מעל ₪{FREE_SHIPPING_FROM[key]}
                              </p>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Customer Details */}
            <div className="bg-white border-4 border-[#545454] rounded-2xl p-8 hard-shadow">
              <h2 className="text-3xl font-black mb-6 flex items-center gap-3">
                <span className="bg-[#545454] text-white w-10 h-10 rounded-full flex items-center justify-center text-lg">
                  2
                </span>
                פרטים למשלוח
              </h2>

            <form id="checkout-form" onSubmit={handleSubmit} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-md font-bold text-[#545454] mb-2">שם פרטי</label>
                  <input
                    type="text"
                    name="firstName"
                    value={formData.firstName}
                    onChange={handleChange}
                    className="input-brutal w-full rounded-lg p-3 text-lg bg-gray-50"
                    required
                  />
                </div>
                <div>
                  <label className="block text-md font-bold text-[#545454] mb-2">שם משפחה</label>
                  <input
                    type="text"
                    name="lastName"
                    value={formData.lastName}
                    onChange={handleChange}
                    className="input-brutal w-full rounded-lg p-3 text-lg bg-gray-50"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-md font-bold text-[#545454] mb-2">אימייל</label>
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  className="input-brutal w-full rounded-lg p-3 text-lg bg-gray-50"
                  aria-describedby="email-hint"
                  required
                />
                <p id="email-hint" className="text-sm text-[#545454] mt-1">אישור ההזמנה יישלח לכתובת הזאת</p>
              </div>

              <div>
                <label className="block text-md font-bold text-[#545454] mb-2">טלפון נייד</label>
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  className="input-brutal w-full rounded-lg p-3 text-lg bg-gray-50"
                  required
                />
              </div>

              <label className="flex items-start gap-3 text-sm text-[#545454] cursor-pointer">
                <input
                  type="checkbox"
                  name="waReminderConsent"
                  checked={formData.waReminderConsent}
                  onChange={(e) => setFormData({ ...formData, waReminderConsent: e.target.checked })}
                  className="w-5 h-5 shrink-0 mt-0.5 accent-[#ec4899]"
                />
                {CHECKOUT_CONSENT_TEXT}
              </label>

              {/* Pickup Point Selector - shown when pickup-point is selected */}
              {shippingMethod === 'pickup-point' && (
                <PickupPointSelector
                  selectedPoint={selectedPickupPoint}
                  onSelect={setSelectedPickupPoint}
                />
              )}

              {/* Structured address - shown only for home delivery */}
              {shippingMethod === 'delivery' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <label className="block text-md font-bold text-[#545454] mb-2">עיר</label>
                      <input
                        type="text"
                        name="city"
                        value={formData.city}
                        onChange={handleChange}
                        className="input-brutal w-full rounded-lg p-3 text-lg bg-gray-50"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-md font-bold text-[#545454] mb-2">רחוב</label>
                      <input
                        type="text"
                        name="street"
                        value={formData.street}
                        onChange={handleChange}
                        className="input-brutal w-full rounded-lg p-3 text-lg bg-gray-50"
                        required
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-6">
                    <div>
                      <label className="block text-md font-bold text-[#545454] mb-2">מספר בית</label>
                      <input
                        type="text"
                        name="houseNumber"
                        value={formData.houseNumber}
                        onChange={handleChange}
                        maxLength={10}
                        className="input-brutal w-full rounded-lg p-3 text-lg bg-gray-50"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-md font-bold text-[#545454] mb-2">דירה (אופציונלי)</label>
                      <input
                        type="text"
                        name="apartment"
                        value={formData.apartment}
                        onChange={handleChange}
                        maxLength={10}
                        className="input-brutal w-full rounded-lg p-3 text-lg bg-gray-50"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Desktop: pay button inside the details card */}
              <div className="hidden lg:block space-y-6">{paySection}</div>
            </form>
            </div>
          </div>

          {/* Order Summary */}
          <div className="lg:w-1/3">
            <div className="bg-white border-4 border-[#545454] rounded-2xl p-6 hard-shadow lg:sticky lg:top-24">
              <h2 className="text-xl font-black mb-6">סיכום הזמנה</h2>

              <div className="space-y-4 mb-6">
                {items.map((item) => {
                  const preorder = getProductById(item.productId)?.preorder;
                  return (
                    <div key={item.productId} className="flex gap-4">
                      <div className="w-16 h-20 bg-gray-100 rounded-lg flex items-center justify-center overflow-hidden">
                        <Image
                          src={item.image}
                          alt={item.name}
                          width={50}
                          height={70}
                          className="object-contain"
                        />
                      </div>
                      <div className="flex-1">
                        <h3 className="font-bold text-sm">{item.name}</h3>
                        {preorder && (
                          <p className="text-xs font-bold text-gray-500">רכישה מוקדמת · צפוי ב{preorder.shipsBy}</p>
                        )}
                        <p className="text-gray-500 text-sm">כמות: {item.quantity}</p>
                        <p className="font-black text-pink-500">
                          {item.regularPrice > item.price ? (
                            <SalePrice
                              price={item.price * item.quantity}
                              was={item.regularPrice * item.quantity}
                              wasClassName="text-[#767676]"
                            />
                          ) : (
                            `₪${item.price * item.quantity}`
                          )}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {shippingNote && (
                <p className="text-xs text-gray-500 -mt-2 mb-4">{shippingNote}</p>
              )}

              <div className="border-t-2 border-[#545454] pt-4 space-y-2">
                {/* Subtotal */}
                <div className="flex justify-between items-center text-gray-600">
                  <span>סכום ביניים:</span>
                  <span className="font-bold">₪{subtotal}</span>
                </div>

                {/* Bundle Discount */}
                {hasBundle && bundleName && (
                  <div className="flex justify-between items-center text-emerald-600">
                    <span className="flex items-center gap-1">
                      <Gift size={16} />
                      הנחת {bundleName}:
                    </span>
                    <span className="font-bold">-₪{bundleDiscount}</span>
                  </div>
                )}

                {saleActive ? (
                  <p className="my-2.5 rounded-lg border-2 border-dashed border-[#545454] px-3 py-2.5 text-[13px] font-bold leading-relaxed text-[#3a3a3a]">
                    במבצע {SALE.name} המחירים כבר כוללים {SALE.percent}% הנחה, ולכן אין שימוש בקופונים.
                  </p>
                ) : (
                  <CouponField
                    value={couponInput}
                    onChange={setCouponInput}
                    onApply={applyCoupon}
                    applied={couponApplied}
                    discount={couponDiscount}
                    message={couponMsg}
                    hasExcludedItem={hasCouponExcludedItem}
                  />
                )}
                {activeCoupon > 0 && (
                  <div className="flex justify-between items-center text-emerald-600">
                    <span>הנחת קופון:</span>
                    <span className="font-bold">-₪{activeCoupon}</span>
                  </div>
                )}

                {/* Shipping */}
                <div className={`flex justify-between items-center ${shippingCost === 0 ? 'text-emerald-600' : 'text-gray-600'}`}>
                  <span className="flex items-center gap-1">
                    {shippingMethod === 'delivery' ? <Truck size={16} /> : <MapPin size={16} />}
                    {SHIPPING_OPTIONS[shippingMethod].label}:
                  </span>
                  <span className="font-bold">{shippingCost === 0 ? 'חינם' : `₪${shippingCost}`}</span>
                </div>
                {couponCostFreeShipping && (
                  <p className="text-xs font-bold text-[#767676]">
                    אחרי הקופון סכום הרכישה נמוך מ-₪{FREE_SHIPPING_FROM[shippingMethod]}, ולכן המשלוח בתשלום.
                  </p>
                )}

                {/* Total */}
                <div className="flex justify-between items-center pt-2 border-t border-gray-200">
                  <span className="text-lg font-bold">סה&quot;כ:</span>
                  <span className="text-3xl font-black">₪{finalTotal}</span>
                </div>
                <SaleSavings amount={saleSavings} sitewideSale={saleActive} />
              </div>
            </div>

            {/* Mobile: pay button after the summary, so the coupon and total are seen first */}
            <div className="lg:hidden mt-6 space-y-4">{paySection}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
