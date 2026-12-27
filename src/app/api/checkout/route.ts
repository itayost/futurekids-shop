import { after, NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { appBaseUrl } from '@/lib/app-url';
import { createPaymentUrl } from '@/lib/icount';
import { priceCart } from '@/lib/cart-pricing';
import { normalizeCode, parseCouponRow, validateCouponForCart } from '@/lib/coupons';
import { getProductById } from '@/lib/products';
import { isCouponExcluded } from '@/lib/promo';
import { isShippingMethod, shippingCostFor } from '@/lib/shipping';
import { hashedUserData } from '@/lib/hashed-user';
import { startCartSequence, withdrawCartSequenceConsent } from '@/lib/cart-sequence/intake';
import { describeError } from '@/lib/cart-sequence/redact';
import { postgresCartSequenceRepository } from '@/lib/cart-sequence/repository';
import type { SequenceItem } from '@/lib/cart-sequence/store';
import { workChanged } from '@/lib/cron-work';
import { clientIp as requestIp, rateLimitAllows } from '@/lib/rate-limit';
import { loadWhatsAppConfig } from '@/lib/whatsapp/config';
import type { Product } from '@/types';

interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
}

interface CheckoutRequest {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  // Free-text address label (pickup-point orders send it; for delivery the
  // server composes it from the structured fields below).
  address?: string;
  street?: string;
  houseNumber?: string;
  apartment?: string;
  items: OrderItem[];
  couponCode?: string;
  // The total the customer was looking at when they pressed pay.
  expectedTotal?: number;
  shippingMethod?: 'pickup-point' | 'delivery';
  pickupPointCode?: string;
  pickupPointName?: string;
  fbc?: string | null;
  fbp?: string | null;
  // The checkout box asking for a WhatsApp reminder if the order is not finished.
  waReminderConsent?: boolean;
}

// The name stored on order_items and printed on the iCount invoice. Pre-order
// lines say so, so packing and the customer's receipt both show when it ships.
function orderLineName(product: Product): string {
  return product.preorder
    ? `${product.name} (רכישה מוקדמת - צפוי ב${product.preorder.shipsBy})`
    : product.name;
}

// The order's creation time, or the request time when the database hands back
// something that is not a valid date.
function orderCreatedAt(value: unknown, now: number): Date {
  const created = new Date(value as string | number | Date);
  return Number.isNaN(created.getTime()) ? new Date(now) : created;
}

// Reminder series one IP can start in an hour. The order itself is never limited.
const WA_START_LIMIT = { scope: 'wa-cart-start', limit: 5, windowSeconds: 3600 };

interface ReminderChoice {
  ip: string;
  orderId: string;
  orderCreatedAt: unknown;
  body: CheckoutRequest;
  items: SequenceItem[];
  now: number;
}

// The box was ticked. The consent is its own statement, so a database without
// the WhatsApp column or tables only loses the reminder, never the order.
// Nothing here may reach the response: every failure is logged and swallowed.
async function startWhatsAppReminder(choice: ReminderChoice): Promise<void> {
  const { orderId, body } = choice;
  try {
    await sql`UPDATE orders SET wa_reminder_consent = true WHERE id = ${orderId}`;
    if (loadWhatsAppConfig() === null) {
      console.info(`[checkout] WhatsApp reminder for order ${orderId}: not configured`);
      return;
    }
    if (!(await rateLimitAllows({ ...WA_START_LIMIT, ip: choice.ip }))) {
      console.info(`[checkout] WhatsApp reminder for order ${orderId}: rate limited`);
      return;
    }
    const outcome = await startCartSequence(
      {
        orderId,
        rawPhone: body.phone,
        email: body.email.trim().toLowerCase(),
        firstName: body.firstName.trim(),
        items: choice.items,
        consent: true,
        createdAt: orderCreatedAt(choice.orderCreatedAt, choice.now),
      },
      { repository: postgresCartSequenceRepository }
    );
    if (outcome === 'started') workChanged('cart-sequences');
    console.info(`[checkout] WhatsApp reminder for order ${orderId}: ${outcome}`);
  } catch (error) {
    console.error(`[checkout] WhatsApp reminder not started for order ${orderId}: ${describeError(error)}`);
  }
}

// The box was unticked: a series running for this phone and email loses its consent.
async function withdrawWhatsAppReminder({ orderId, body }: ReminderChoice): Promise<void> {
  try {
    const cancelled = await withdrawCartSequenceConsent(body.phone, body.email, {
      repository: postgresCartSequenceRepository,
    });
    if (cancelled > 0) {
      console.info(`[checkout] WhatsApp reminder cancelled at order ${orderId}: consent withdrawn`);
    }
  } catch (error) {
    console.error(`[checkout] WhatsApp consent withdrawal failed at order ${orderId}: ${describeError(error)}`);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body: CheckoutRequest = await request.json();

    // Whitelist the shipping method so it can't be omitted (free) or forged (NaN total).
    if (!isShippingMethod(body.shippingMethod)) {
      return NextResponse.json({ error: 'Invalid shipping method' }, { status: 400 });
    }

    // Validate required fields; the address shape depends on the shipping method.
    const missingAddress =
      body.shippingMethod === 'delivery'
        ? !body.street || !body.houseNumber
        : !body.address;
    if (!body.firstName || !body.lastName || !body.email || !body.phone || !body.city || missingAddress) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Combined address label, kept alongside the structured columns so the
    // admin UI and iCount keep working off a single string.
    const street = body.shippingMethod === 'delivery' ? body.street?.trim() || null : null;
    const houseNumber = body.shippingMethod === 'delivery' ? body.houseNumber?.trim() || null : null;
    const apartment = body.shippingMethod === 'delivery' ? body.apartment?.trim() || null : null;
    const address =
      body.shippingMethod === 'delivery'
        ? `${street} ${houseNumber}` + (apartment ? `, דירה ${apartment}` : '')
        : body.address!;

    if (!body.items || body.items.length === 0) {
      return NextResponse.json(
        { error: 'Order must contain at least one item' },
        { status: 400 }
      );
    }

    // One moment for the whole order, so price and coupon eligibility agree.
    const now = Date.now();

    // Server-authoritative line items: resolve price + name from the catalog by
    // productId; the client is trusted only for quantity. Never trust client prices.
    const orderLines: {
      productId: string;
      name: string;
      price: number;
      quantity: number;
      excludeFromCoupons?: boolean;
    }[] = [];
    for (const it of body.items) {
      const product = getProductById(it.productId);
      if (!product) {
        return NextResponse.json({ error: 'Invalid product in order' }, { status: 400 });
      }
      const quantity = Number(it.quantity);
      if (!Number.isInteger(quantity) || quantity <= 0) {
        return NextResponse.json({ error: 'Invalid quantity in order' }, { status: 400 });
      }
      orderLines.push({
        productId: product.id,
        name: orderLineName(product),
        price: product.price,
        quantity,
        excludeFromCoupons: isCouponExcluded(product, now),
      });
    }

    // Server-authoritative amounts — never trust client-sent totals.
    const { lines: lineItems, bundleDiscount, bundleName, total: productsTotal } = priceCart(orderLines, now);


    let couponCode: string | null = null;
    let couponDiscount = 0;
    const rawCode = normalizeCode(body.couponCode || '');
    if (rawCode) {
      const couponRows = await sql`SELECT * FROM coupons WHERE code = ${rawCode} LIMIT 1`;
      const coupon = couponRows[0] ? parseCouponRow(couponRows[0] as Record<string, unknown>) : null;
      const check = validateCouponForCart(coupon, lineItems, new Date(now));
      if (check.valid) {
        couponCode = check.code;
        couponDiscount = check.discount;
      } else {
        // Coupon was applied by the client but is no longer valid — do not silently
        // charge full price. Return the updated total for the customer to confirm.
        return NextResponse.json(
          {
            couponRejected: true,
            message: check.message,
            total: productsTotal + shippingCostFor(body.shippingMethod, productsTotal),
          },
          { status: 409 }
        );
      }
    }

    // Free shipping is earned by what the products cost after every discount,
    // the coupon included.
    const shippingCost = shippingCostFor(body.shippingMethod, productsTotal - couponDiscount);
    const total = productsTotal - couponDiscount + shippingCost;

    // The browser's clock decides what the page shows, so a tab left open across
    // the sale boundary (or a wrong clock) can display a different total. Never
    // charge a number the customer did not see: send it back for them to confirm.
    if (typeof body.expectedTotal === 'number' && body.expectedTotal !== total) {
      return NextResponse.json({ priceChanged: true, total }, { status: 409 });
    }

    // Capture Meta tracking params for CAPI
    const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null;
    const clientUa = request.headers.get('user-agent') || null;

    // Get PayPage ID from environment
    const paypageId = parseInt(process.env.ICOUNT_PAYPAGE_ID || '6');

    // Only an explicit true counts as consent.
    const waReminderConsent = body.waReminderConsent === true;

    // Step 1: Create order in database with PENDING status
    const orderResult = await sql`
      INSERT INTO orders (email, first_name, last_name, phone, address, city, street, house_number, apartment, total, status, shipping_method, shipping_cost, pickup_point_code, pickup_point_name, bundle_discount, bundle_name, coupon_code, coupon_discount, fb_click_id, fb_browser_id, client_ip, client_ua)
      VALUES (${body.email}, ${body.firstName}, ${body.lastName}, ${body.phone}, ${address}, ${body.city}, ${street}, ${houseNumber}, ${apartment}, ${total}, 'PENDING', ${body.shippingMethod || null}, ${shippingCost},${body.pickupPointCode || null}, ${body.pickupPointName || null}, ${bundleDiscount}, ${bundleName}, ${couponCode}, ${couponDiscount}, ${body.fbc || null}, ${body.fbp || null}, ${clientIp}, ${clientUa})
      RETURNING id, created_at
    `;

    const order = orderResult[0];

    // Create order items (catalog-authoritative name + price)
    for (const item of lineItems) {
      await sql`
        INSERT INTO order_items (order_id, product_id, product_name, quantity, price)
        VALUES (${order.id}, ${item.productId}, ${item.name}, ${item.quantity}, ${item.price})
      `;
    }

    // Neither path can throw or touch the checkout response or the payment flow.
    // after() runs it once the response is out, so the buyer never waits on it.
    const reminderChoice: ReminderChoice = {
      ip: requestIp(request),
      orderId: String(order.id),
      orderCreatedAt: order.created_at,
      body,
      items: lineItems.map((l) => ({ productId: l.productId, quantity: l.quantity })),
      now,
    };
    after(() =>
      waReminderConsent ? startWhatsAppReminder(reminderChoice) : withdrawWhatsAppReminder(reminderChoice)
    );

    // Step 2: Generate iCount payment URL
    const baseUrl = appBaseUrl();
    const successUrl = `${baseUrl}/payment/success?orderId=${order.id}`;
    const failureUrl = `${baseUrl}/payment/failed?orderId=${order.id}`;
    const ipnUrl = `${baseUrl}/api/payment/ipn`;

    try {
      // Build items list for iCount (catalog-authoritative)
      const icountItems = lineItems.map((item) => ({
        name: item.name,
        price: item.price,
        quantity: item.quantity,
      }));

      // Add discount lines (server-computed)
      if (bundleDiscount > 0) {
        icountItems.push({ name: 'הנחת מארז', price: -bundleDiscount, quantity: 1 });
      }
      if (couponDiscount > 0 && couponCode) {
        icountItems.push({ name: `קופון: ${couponCode}`, price: -couponDiscount, quantity: 1 });
      }

      // Add shipping cost (server-derived)
      if (shippingCost > 0) {
        let shippingLabel = 'משלוח';
        if (body.shippingMethod === 'delivery') {
          shippingLabel = 'משלוח עד הבית';
        } else if (body.shippingMethod === 'pickup-point') {
          shippingLabel = body.pickupPointName
            ? `נקודת איסוף: ${body.pickupPointName}`
            : 'נקודת איסוף';
        }
        icountItems.push({
          name: shippingLabel,
          price: shippingCost,
          quantity: 1,
        });
      }

      const { saleUrl, saleUniqid } = await createPaymentUrl({
        paypageId,
        items: icountItems,
        customer: {
          name: `${body.firstName} ${body.lastName}`,
          email: body.email,
          phone: body.phone,
          city: body.city,
          street: address,
        },
        orderId: order.id,
        successUrl,
        failureUrl,
        ipnUrl,
      });

      // Store sale_uniqid in order for later verification
      await sql`
        UPDATE orders SET icount_doc_id = ${saleUniqid} WHERE id = ${order.id}
      `;

      // Return payment page URL for redirect
      return NextResponse.json({
        success: true,
        orderId: order.id,
        paymentUrl: saleUrl,
        saleUniqid,
        // The buyer's own details, hashed, for the tracking events.
        userData: hashedUserData({ email: body.email, phone: body.phone }),
      });

    } catch (icountError) {
      console.error('iCount payment URL generation failed:', icountError);
      return NextResponse.json(
        {
          error: icountError instanceof Error ? icountError.message : 'Payment service unavailable',
          orderId: order.id
        },
        { status: 503 }
      );
    }

  } catch (error) {
    console.error('Checkout error:', error);
    return NextResponse.json(
      { error: 'Failed to process checkout' },
      { status: 500 }
    );
  }
}
