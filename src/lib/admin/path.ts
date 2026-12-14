export const isAdminPath = (pathname: string) => pathname === '/admin' || pathname.startsWith('/admin/');

export const CLUB_PATH = '/admin/members';
export const BLOCK_PATH = `${CLUB_PATH}/block`;

export const COUPONS_PATH = '/admin/coupons';
export const NEW_COUPON_PATH = `${COUPONS_PATH}/new`;

const FOCUSED_UNDER = ['/admin/orders/', `${CLUB_PATH}/`, `${COUPONS_PATH}/`];

// Screens for one task. On a phone they swap the title and the menu for a
// single way back.
export const isFocusedPath = (pathname: string) =>
  pathname === '/admin/ship' || FOCUSED_UNDER.some((start) => pathname.startsWith(start));

export const orderPath = (id: string) => `/admin/orders/${encodeURIComponent(id)}`;

// By the id of the row: an email does not belong in an address.
export const personPath = (id: string) => `${CLUB_PATH}/${encodeURIComponent(id)}`;
export const removePath = (id: string) => `${personPath(id)}/remove`;

export const couponPath = (id: string) => `${COUPONS_PATH}/${encodeURIComponent(id)}`;
export const editCouponPath = (id: string) => `${couponPath(id)}/edit`;
