import { json, request, saveFile } from './api';
import type { AdminOrder, OrderStatus, RecentOrders, ShippingType } from './orders';

const NONE_CHANGED = 404;
const NOTHING_TO_EXPORT = 409;

export async function fetchRecentOrders(): Promise<RecentOrders> {
  return (await (await request('/api/orders')).json()) as RecentOrders;
}

export async function fetchOlderOrders(): Promise<AdminOrder[]> {
  const { orders } = (await (await request('/api/orders?part=older')).json()) as { orders: AdminOrder[] };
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

const FILE_NAME = /filename="([^"]+)"/;

// Saves the Chita file on the device, or answers false when no order is left
// for it.
export async function downloadChitaFile(asked: FileRequest): Promise<boolean> {
  const response = await request('/api/admin/orders/export', json('POST', asked), [NOTHING_TO_EXPORT]);
  if (response.status === NOTHING_TO_EXPORT) return false;

  const name = FILE_NAME.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'chita.csv';
  saveFile(await response.blob(), name);
  return true;
}
