import type { SequenceStatus } from '@/lib/cart-sequence/store';

export interface SequenceStepRow {
  step: number;
  status: string;
  sentAt: string | null;
}

export interface SequenceRow {
  id: number;
  createdAt: string;
  firstName: string;
  phone: string;
  email: string;
  status: SequenceStatus;
  steps: SequenceStepRow[];
  convertedAt: string | null;
}

export interface OptOutRow {
  phone: string;
  reason: string;
  optedOutAt: string;
}

export interface AdminWhatsappStats {
  started: number;
  sent: number;
  recovered: number;
}

export interface AdminWhatsappPayload {
  stats: AdminWhatsappStats;
  sequences: SequenceRow[];
  optOuts: OptOutRow[];
}
