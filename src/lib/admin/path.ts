export const isAdminPath = (pathname: string) => pathname === '/admin' || pathname.startsWith('/admin/');

// Screens for one task. On a phone they swap the title and the menu for a
// single way back.
export const isFocusedPath = (pathname: string) => pathname === '/admin/ship' || pathname.startsWith('/admin/orders/');

export const orderPath = (id: string) => `/admin/orders/${encodeURIComponent(id)}`;
