import type { EmailCampaign, EmailListRow, EmailProblem, EmailResults } from './types';

export interface EmailsPayload {
  emails: EmailListRow[];
  audiences: { all: number; nonBuyers: number };
  dryRun: boolean;
  quiet: boolean;
  /** Whether a real send can go: the shop address and the email service secrets are set. */
  senderReady: boolean;
  /** People per cron run: the send screen's minutes come from it. */
  batchSize: number;
}

export interface EmailPayload {
  email: EmailCampaign;
  /** Only once the email has started. */
  results: EmailResults | null;
  problems: EmailProblem[];
}

export interface EmailAttention {
  stopped: boolean;
}
