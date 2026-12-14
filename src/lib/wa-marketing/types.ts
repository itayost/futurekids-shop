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

export type CampaignStatus = 'sending' | 'paused' | 'done';

/** One campaign as the admin page shows it. */
export interface CampaignRow {
  id: number;
  messageId: number;
  /** The message's title. */
  title: string;
  status: CampaignStatus;
  /** A trial campaign reaches nobody. */
  dryRun: boolean;
  note: string;
  createdAt: string;
  /** Finished less than 10 minutes ago: Meta may still report messages it could not deliver. */
  settling: boolean;
  counts: { waiting: number; sent: number; trial: number; failed: number; unknown: number; skipped: number };
}

export interface CampaignsPayload {
  campaigns: CampaignRow[];
  /** The server's mode: a trial campaign reaches nobody. */
  dryRun: boolean;
  dailyCap: number;
  /** The sends of the last 24 hours used up the daily cap, so nothing goes out until some of them are older. */
  capReached: boolean;
  /** True while the server holds messages back for quiet hours. */
  quiet: boolean;
}
