import type { RemindersPayload } from '@/lib/cart-sequence/admin-types';
import type { CampaignsPayload, ConnectionPayload, MessagesPayload } from '@/lib/wa-marketing/types';
import { request } from './api';
import type { Attention } from './whatsapp';

const ROOT = '/api/admin/whatsapp';
const NOT_SET_UP = 503;

const read = async <T>(path: string): Promise<T> => (await request(`${ROOT}${path}`)).json() as Promise<T>;

export const fetchAttention = () => read<Attention>('/attention');
export const fetchConnection = () => read<ConnectionPayload>('/connection');
export const fetchReminders = () => read<RemindersPayload>('/reminders');
export const fetchMessages = () => read<MessagesPayload>('/messages');

// The sends with what the server allows now, or that WhatsApp is not set up on
// the site at all.
export type Sends = CampaignsPayload | 'not-set-up';

export async function fetchSends(): Promise<Sends> {
  const response = await request(`${ROOT}/campaigns`, undefined, [NOT_SET_UP]);
  return response.status === NOT_SET_UP ? 'not-set-up' : response.json();
}
