import { NextResponse, type NextRequest } from 'next/server';
import { keptReturnParams, PAYMENT_RETURN_COOKIE, PAYMENT_RETURN_MAX_AGE_S } from '@/lib/payment-return';

// The buyer comes back from iCount with customer and card details in the URL.
// Redirect to the bare path before the page, and with it GA4, the Meta Pixel
// and GTM, ever sees them; the few values the page needs travel in a cookie.
export function proxy(request: NextRequest) {
  const { nextUrl } = request;
  if (!nextUrl.search) return NextResponse.next();

  const response = NextResponse.redirect(new URL(nextUrl.pathname, request.url), 303);
  const kept = keptReturnParams(nextUrl.searchParams).toString();
  if (kept) {
    response.cookies.set(PAYMENT_RETURN_COOKIE, kept, {
      path: '/payment',
      maxAge: PAYMENT_RETURN_MAX_AGE_S,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    });
  }
  return response;
}

export const config = {
  matcher: ['/payment/success', '/payment/failed'],
};
