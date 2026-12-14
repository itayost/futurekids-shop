import type { AccountStatus } from '@/lib/whatsapp/account-status';
import { UNKNOWN_OUTCOME_NOTE } from './message-notes';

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
  /** Null without a button. One side may still be empty while it is a draft. */
  button: { label: string; url: string } | null;
  status: MessageStatus;
  statusNote: string;
  /** The message this one was written to replace. */
  fixesId: number | null;
  /** Goes up with every save, so an old copy of a draft is known as old. */
  revision: number;
  createdAt: string;
  /** When it was last saved, or when its status last changed. */
  updatedAt: string;
}

/** The creation call was made and nobody knows if Meta got it. */
export function hasUnknownOutcome({ status, statusNote }: Pick<MarketingMessage, 'status' | 'statusNote'>): boolean {
  return status === 'draft' && statusNote === UNKNOWN_OUTCOME_NOTE;
}

/** A draft that can still be written over and sent. */
export function isOpenDraft(message: Pick<MarketingMessage, 'status' | 'statusNote'>): boolean {
  return message.status === 'draft' && !hasUnknownOutcome(message);
}

export interface MessagesPayload {
  messages: MarketingMessage[];
  /** False when Meta could not be asked, so statuses may be out of date. */
  refreshed: boolean;
  imagesEnabled: boolean;
}

export type CampaignStatus = 'sending' | 'paused' | 'done';

export interface CampaignCounts {
  waiting: number;
  sent: number;
  trial: number;
  failed: number;
  unknown: number;
  /** Opted out before their turn came. */
  skipped: number;
  /** The campaign was ended before their turn came: they got nothing. */
  cancelled: number;
}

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
  finishedAt: string | null;
  /** Finished less than 10 minutes ago: Meta may still report messages it could not deliver. */
  settling: boolean;
  counts: CampaignCounts;
}

export interface CampaignsPayload {
  campaigns: CampaignRow[];
  /** The server's mode: a trial campaign reaches nobody. */
  dryRun: boolean;
  dailyCap: number;
  /** What is left of it now. At 0 nothing goes out until some sends are more than 24 hours old. */
  capLeft: number;
  sendsPerMinute: number;
  /** People on the list who did not opt out. */
  listSize: number;
  /** True while the server holds messages back for quiet hours. */
  quiet: boolean;
}
