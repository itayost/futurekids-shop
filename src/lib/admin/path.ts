export const isAdminPath = (pathname: string) => pathname === '/admin' || pathname.startsWith('/admin/');

export const ORDERS_PATH = '/admin';

export const CLUB_PATH = '/admin/members';
export const BLOCK_PATH = `${CLUB_PATH}/block`;
export const CLUB_WHATSAPP_PATH = `${CLUB_PATH}?show=whatsapp`;

export const COUPONS_PATH = '/admin/coupons';
export const NEW_COUPON_PATH = `${COUPONS_PATH}/new`;

export const WHATSAPP_PATH = '/admin/whatsapp';
export const isWhatsappPath = (pathname: string) => pathname === WHATSAPP_PATH || pathname.startsWith(`${WHATSAPP_PATH}/`);
export const MESSAGES_PATH = `${WHATSAPP_PATH}/messages`;
export const NEW_MESSAGE_PATH = `${MESSAGES_PATH}/new`;
export const REMINDERS_PATH = `${WHATSAPP_PATH}/reminders`;

export const EMAILS_PATH = '/admin/emails';
export const isEmailsPath = (pathname: string) => pathname === EMAILS_PATH || pathname.startsWith(`${EMAILS_PATH}/`);
export const NEW_EMAIL_PATH = `${EMAILS_PATH}/new`;

const FOCUSED_UNDER = ['/admin/orders/', `${CLUB_PATH}/`, `${COUPONS_PATH}/`, `${MESSAGES_PATH}/`, `${EMAILS_PATH}/`];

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

export const messagePath = (id: number) => `${MESSAGES_PATH}/${id}`;
/** The message an address is about. null for a new one. */
export function messageIdIn(pathname: string): number | null {
  const id = /^\/admin\/whatsapp\/messages\/(\d+)(\/|$)/.exec(pathname)?.[1];
  return id ? Number(id) : null;
}
export const editMessagePath = (id: number) => `${messagePath(id)}/edit`;
export const sendMessagePath = (id: number) => `${messagePath(id)}/send`;

export const emailPath = (id: number) => `${EMAILS_PATH}/${id}`;
export const emailCheckPath = (id: number) => `${emailPath(id)}/check`;
export const emailSendPath = (id: number) => `${emailPath(id)}/send`;

/** The email an address is about. null for a new one. */
export function emailIdIn(pathname: string): number | null {
  const id = /^\/admin\/emails\/(\d+)(\/|$)/.exec(pathname)?.[1];
  return id ? Number(id) : null;
}
