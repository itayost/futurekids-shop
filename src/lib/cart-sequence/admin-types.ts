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
  /** When the next reminder goes out; null once nothing waits. */
  nextDueAt: string | null;
}

export interface ReminderStats {
  started: number;
  sent: number;
  recovered: number;
}

export interface RemindersPayload {
  /** Off: not set up on the site. Practice: every step runs and nobody gets anything. */
  mode: 'off' | 'practice' | 'on';
  stats: ReminderStats;
  sequences: SequenceRow[];
}
