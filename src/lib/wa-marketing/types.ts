import type { AccountStatus } from '@/lib/whatsapp/account-status';

/** One row of the mailing list as the admin page shows it. */
export interface SubscriberRow {
  phone: string;
  firstName: string;
  email: string;
  consentedAt: string;
  optedOut: boolean;
}

export type ConnectionPayload =
  | { state: 'not-configured' }
  | { state: 'error'; dryRun: boolean; reason: string }
  | { state: 'connected'; dryRun: boolean; account: AccountStatus };

export type MessageStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'unavailable';

/** One marketing message as the admin pages show it. */
export interface MarketingMessage {
  id: number;
  name: string;
  title: string;
  /** As written, with the name token. */
  body: string;
  imageUrl: string | null;
  button: { label: string; url: string } | null;
  status: MessageStatus;
  statusNote: string;
  createdAt: string;
}

export interface MessagesPayload {
  messages: MarketingMessage[];
  /** False when Meta could not be asked, so statuses may be out of date. */
  refreshed: boolean;
  imagesEnabled: boolean;
}
