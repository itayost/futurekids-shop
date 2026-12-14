import type { AdminOrder, OrderStatus, ShippingType } from './orders';

// The session ended: the frame answers this with the login.
export class SignedOutError extends Error {}

const NOT_SIGNED_IN = 401;
const NONE_CHANGED = 404;
const NOTHING_TO_EXPORT = 409;

async function request(url: string, init?: RequestInit, allowed: number[] = []): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status === NOT_SIGNED_IN) throw new SignedOutError();
  if (!response.ok && !allowed.includes(response.status)) throw new Error(`${url} answered ${response.status}`);
  return response;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export async function fetchOrders(): Promise<AdminOrder[]> {
  const { orders } = (await (await request('/api/orders')).json()) as { orders: AdminOrder[] };
  return orders;
}

export type ChangedOrder = Pick<AdminOrder, 'id' | 'status' | 'shipped_at'>;

// Answers the orders that changed. With `from`, an order that has left that
// status in the meantime is not touched and not answered.
export async function patchOrders(orderIds: string[], status: OrderStatus, from?: OrderStatus): Promise<ChangedOrder[]> {
  const response = await request('/api/orders', json('PATCH', { orderIds, status, from }), [NONE_CHANGED]);
  if (response.status === NONE_CHANGED) return [];
  const { orders } = (await response.json()) as { orders: ChangedOrder[] };
  return orders;
}

export async function deleteOrder(id: string): Promise<void> {
  await request(`/api/orders?id=${encodeURIComponent(id)}`, { method: 'DELETE' }, [NONE_CHANGED]);
}

export interface FileRequest {
  type: ShippingType;
  again: boolean;
  preorders: boolean;
}

const KEEP_FILE_MS = 60 * 1000;
const FILE_NAME = /filename="([^"]+)"/;

// Saves the Chita file on the device, or answers false when no order is left
// for it.
export async function downloadChitaFile(asked: FileRequest): Promise<boolean> {
  const response = await request('/api/admin/orders/export', json('POST', asked), [NOTHING_TO_EXPORT]);
  if (response.status === NOTHING_TO_EXPORT) return false;

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = FILE_NAME.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'chita.csv';
  link.click();
  // Safari reads the file after the click returns, so it must still be there.
  setTimeout(() => URL.revokeObjectURL(url), KEEP_FILE_MS);
  return true;
}
