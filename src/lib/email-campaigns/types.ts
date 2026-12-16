export interface EmailContent {
  name: string;
  subject: string;
  preheader: string;
  headline: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
  imageUrl: string | null;
}

export type Audience = 'all' | 'non_buyers';

export type CampaignStatus = 'draft' | 'sending' | 'paused' | 'done';

export type RecipientStatus =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'dry_run'
  | 'failed'
  | 'unknown'
  | 'skipped'
  | 'cancelled';

export interface EmailCampaign {
  id: number;
  content: EmailContent;
  status: CampaignStatus;
  audience: Audience | null;
  dryRun: boolean;
  note: string;
  revision: number;
  testedRevision: number | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface EmailListRow {
  id: number;
  name: string;
  subject: string;
  imageUrl: string | null;
  status: CampaignStatus;
  note: string;
  dryRun: boolean;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  total: number;
  /** Every recipient row that is not queued or sending. */
  handled: number;
  sent: number;
  /** Of the sent, how many bounced: the list's "reached" leaves them out, as the result screen does. */
  bounced: number;
  clicked: number;
}

export interface EmailResults {
  total: number;
  sent: number;
  dryRun: number;
  failed: number;
  unknown: number;
  skipped: number;
  cancelled: number;
  bounced: number;
  clicked: number;
  unsubscribed: number;
  complained: number;
  /** People who unsubscribed, complained or both, each counted once. */
  removed: number;
}

export interface EmailProblem {
  field: keyof EmailContent;
  text: string;
}
