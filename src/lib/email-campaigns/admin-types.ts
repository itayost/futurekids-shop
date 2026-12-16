import type { EmailCampaign, EmailListRow, EmailProblem, EmailResults } from './types';

export interface EmailsPayload {
  emails: EmailListRow[];
  audiences: { all: number; nonBuyers: number };
  dryRun: boolean;
  quiet: boolean;
  senderReady: boolean;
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
