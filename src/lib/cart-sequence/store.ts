export type SequenceStatus =
  | 'active'
  | 'converted'
  | 'opted_out'
  | 'cancelled'
  | 'expired'
  | 'done'
  | 'failed';

export interface SequenceItem {
  productId: string;
  quantity: number;
}

export interface NewSequence {
  orderId: string;
  phone: string;
  email: string;
  firstName: string;
  items: SequenceItem[];
  restoreToken: string;
  consentText: string;
  createdAt: Date;
  nextDueAt: Date;
}

export interface DueSequence {
  id: number;
  orderId: string;
  phone: string;
  email: string;
  firstName: string;
  restoreToken: string;
  createdAt: Date;
  step: number;
}

export type StepClaim =
  | { kind: 'claimed'; attempts: number }
  | { kind: 'done' }
  | { kind: 'in-flight' }
  | { kind: 'stale' }
  | { kind: 'inactive' };

export interface CartSequenceRepository {
  insert(s: NewSequence): Promise<number | null>;
  activeIdForPhone(phone: string): Promise<number | null>;
  refresh(
    id: number,
    r: { orderId: string; email: string; firstName: string; items: SequenceItem[] },
  ): Promise<void>;
  startedWithinCooldown(phone: string, now: Date): Promise<boolean>;
  claimDue(limit: number, now: Date): Promise<DueSequence[]>;
  claimStep(id: number, step: number): Promise<StepClaim>;
  markStepSent(id: number, step: number, messageId: string, status: 'sent' | 'dry_run'): Promise<void>;
  markStepFailed(id: number, step: number, note: string): Promise<void>;
  advance(id: number, nextStep: number, nextDueAt: Date): Promise<void>;
  finish(id: number, status: SequenceStatus, note: string): Promise<void>;
  retryAt(id: number, dueAt: Date): Promise<void>;
  release(id: number): Promise<void>;
  hasPaidOrderSince(email: string, phoneKeys: string[], since: Date): Promise<boolean>;
  /**
   * True when the email unsubscribed from club marketing at or after `since`.
   * An empty email is false.
   */
  isEmailUnsubscribedSince(email: string, since: Date): Promise<boolean>;
  /**
   * Cancels the active series with this phone and this email, if any, and
   * returns how many it cancelled. An empty email cancels nothing.
   */
  cancelActiveForContact(phone: string, email: string, note: string): Promise<number>;
}
