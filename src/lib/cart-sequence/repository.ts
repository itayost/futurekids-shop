import { sql } from '@/lib/db';
import type {
  CartSequenceRepository,
  DueSequence,
  StepClaim,
} from './store';
import { COOLDOWN_HOURS } from './steps';

/*
 * Neon's HTTP driver has no multi-statement transactions, so every claim here
 * is one statement that both decides and records. Intervals are literals: a
 * tagged template binds ${...} as a value, and `interval '$1'` is not SQL.
 */

const MAX_NOTE_LENGTH = 500;

export const postgresCartSequenceRepository: CartSequenceRepository = {
  /**
   * `ON CONFLICT DO NOTHING` with no target covers both unique indexes: the
   * restore token and the one active sequence per phone. created_at is the
   * order's own, so the paid check can see the sequence's own order.
   */
  async insert(s) {
    const rows = await sql`
      INSERT INTO wa_cart_sequences (
        order_id, phone, email, first_name, items, restore_token, consent_text,
        status, next_step, next_due_at, created_at, updated_at
      ) VALUES (
        ${s.orderId}, ${s.phone}, ${s.email}, ${s.firstName},
        ${JSON.stringify(s.items)}::jsonb, ${s.restoreToken}, ${s.consentText},
        'active', 1, ${s.nextDueAt}, ${s.createdAt}, NOW()
      )
      ON CONFLICT DO NOTHING
      RETURNING id
    `;
    return rows.length === 1 ? Number(rows[0].id) : null;
  },

  async activeIdForPhone(phone) {
    const rows = await sql`
      SELECT id FROM wa_cart_sequences WHERE phone = ${phone} AND status = 'active' LIMIT 1
    `;
    return rows.length === 1 ? Number(rows[0].id) : null;
  },

  /** Keeps the token, created_at and the schedule; only the order details change. */
  async refresh(id, r) {
    await sql`
      UPDATE wa_cart_sequences
      SET order_id = ${r.orderId}, email = ${r.email}, first_name = ${r.firstName},
          items = ${JSON.stringify(r.items)}::jsonb, updated_at = NOW()
      WHERE id = ${id} AND status = 'active'
    `;
  },

  async startedWithinCooldown(phone, now) {
    const rows = await sql`
      SELECT 1 FROM wa_cart_sequences
      WHERE phone = ${phone}
        AND created_at > ${now}::timestamptz - make_interval(hours => ${COOLDOWN_HOURS}::int)
      LIMIT 1
    `;
    return rows.length > 0;
  },

  /**
   * FOR UPDATE SKIP LOCKED lets two overlapping ticks split the due rows. A
   * claim older than ten minutes belongs to a tick that died, and is taken over.
   */
  async claimDue(limit, now): Promise<DueSequence[]> {
    const rows = await sql`
      UPDATE wa_cart_sequences
      SET claimed_at = ${now}, updated_at = NOW()
      WHERE id IN (
        SELECT id FROM wa_cart_sequences
        WHERE status = 'active'
          AND next_due_at <= ${now}
          AND (claimed_at IS NULL OR claimed_at < ${now}::timestamptz - interval '10 minutes')
        ORDER BY next_due_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, order_id, phone, email, first_name, restore_token, created_at, next_step
    `;
    return rows.map((row) => ({
      id: Number(row.id),
      orderId: String(row.order_id),
      phone: String(row.phone),
      email: String(row.email),
      firstName: String(row.first_name ?? ''),
      restoreToken: String(row.restore_token),
      createdAt: new Date(row.created_at),
      step: Number(row.next_step),
    }));
  },

  /**
   * The primary key on (sequence_id, step) guards against a second send. Only a
   * failed step is re-claimable. A pending step whose tick died has an unknown
   * outcome, so it is reported as 'stale' and never sent again: a reminder goes
   * out at most once per step. Both the insert and the re-claim require the
   * sequence to still be active, in the same statement.
   */
  async claimStep(id, step): Promise<StepClaim> {
    const rows = await sql`
      INSERT INTO wa_cart_sequence_messages (sequence_id, step, status, attempts)
      SELECT ${id}::bigint, ${step}::integer, 'pending', 1
      WHERE EXISTS (SELECT 1 FROM wa_cart_sequences WHERE id = ${id} AND status = 'active')
      ON CONFLICT (sequence_id, step) DO UPDATE
        SET status = 'pending', last_error = '',
            attempts = wa_cart_sequence_messages.attempts + 1, updated_at = NOW()
        WHERE wa_cart_sequence_messages.status = 'failed'
          AND EXISTS (SELECT 1 FROM wa_cart_sequences WHERE id = ${id} AND status = 'active')
      RETURNING attempts
    `;
    if (rows.length === 1) return { kind: 'claimed', attempts: Number(rows[0].attempts) };

    const existing = await sql`
      SELECT
        (SELECT status FROM wa_cart_sequences WHERE id = ${id}) AS sequence_status,
        (SELECT status FROM wa_cart_sequence_messages
          WHERE sequence_id = ${id} AND step = ${step}) AS step_status,
        (SELECT updated_at < NOW() - interval '10 minutes' FROM wa_cart_sequence_messages
          WHERE sequence_id = ${id} AND step = ${step}) AS step_old
    `;
    const row = existing[0];
    if (row?.sequence_status !== 'active') return { kind: 'inactive' };
    if (row.step_status === 'sent' || row.step_status === 'dry_run') return { kind: 'done' };
    return row.step_status === 'pending' && row.step_old === true
      ? { kind: 'stale' }
      : { kind: 'in-flight' };
  },

  async markStepSent(id, step, messageId, status) {
    await sql`
      UPDATE wa_cart_sequence_messages
      SET status = ${status}, whatsapp_message_id = ${messageId},
          sent_at = NOW(), updated_at = NOW()
      WHERE sequence_id = ${id} AND step = ${step}
    `;
  },

  async markStepFailed(id, step, note) {
    await sql`
      UPDATE wa_cart_sequence_messages
      SET status = 'failed', last_error = ${note.slice(0, MAX_NOTE_LENGTH)}, updated_at = NOW()
      WHERE sequence_id = ${id} AND step = ${step}
    `;
  },

  /*
   * advance, finish and retryAt only touch an active sequence, so a status
   * written by a payment or opt-out while the step was in flight is never
   * overwritten. release only clears the claim and needs no guard.
   */
  async advance(id, nextStep, nextDueAt) {
    await sql`
      UPDATE wa_cart_sequences
      SET next_step = ${nextStep}, next_due_at = ${nextDueAt}, claimed_at = NULL, updated_at = NOW()
      WHERE id = ${id} AND status = 'active'
    `;
  },

  async finish(id, status, note) {
    await sql`
      UPDATE wa_cart_sequences
      SET status = ${status}, note = ${note}, next_due_at = NULL, claimed_at = NULL, updated_at = NOW(),
          converted_at = CASE WHEN ${status} = 'converted' THEN NOW() ELSE converted_at END
      WHERE id = ${id} AND status = 'active'
    `;
  },

  async retryAt(id, dueAt) {
    await sql`
      UPDATE wa_cart_sequences
      SET next_due_at = ${dueAt}, claimed_at = NULL, updated_at = NOW()
      WHERE id = ${id} AND status = 'active'
    `;
  },

  async release(id) {
    await sql`UPDATE wa_cart_sequences SET claimed_at = NULL WHERE id = ${id}`;
  },

  /**
   * Orders store phones as typed, with dashes and spaces, so they are reduced
   * to digits before comparing. The class is '[^0-9]', not '\D': inside a JS
   * template literal '\D' cooks to a plain 'D'. An order created before the
   * series but paid after it started counts too: the customer went back to it.
   */
  async hasPaidOrderSince(email, phoneKeys, since) {
    const rows = await sql`
      SELECT EXISTS (
        SELECT 1 FROM orders
        WHERE status IN ('PAID', 'SHIPPED', 'DELIVERED')
          AND (created_at >= ${since}::timestamptz OR paid_at >= ${since}::timestamptz)
          AND (LOWER(email) = LOWER(${email})
               OR regexp_replace(phone, '[^0-9]', '', 'g') = ANY(${phoneKeys}::text[]))
      ) AS paid
    `;
    return rows[0]?.paid === true;
  },

  /** club_members stores emails lower-cased. */
  async isEmailUnsubscribedSince(email, since) {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return false;
    const rows = await sql`
      SELECT 1 FROM club_members
      WHERE email = ${normalized} AND unsubscribed_at >= ${since}::timestamptz
      LIMIT 1
    `;
    return rows.length > 0;
  },

  /**
   * A later checkout with the box unticked withdraws the consent the series
   * runs on. Both the phone and the email must match, so a checkout typed with
   * someone else's phone cannot stop their series.
   */
  async cancelActiveForContact(phone, email, note) {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return 0;
    const rows = await sql`
      UPDATE wa_cart_sequences
      SET status = 'cancelled', note = ${note}, updated_at = NOW()
      WHERE phone = ${phone} AND LOWER(email) = ${normalized} AND status = 'active'
      RETURNING id
    `;
    return rows.length;
  },
};
