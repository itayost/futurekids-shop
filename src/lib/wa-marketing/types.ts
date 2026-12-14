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
