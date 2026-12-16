import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { loadWhatsAppConfig } from '@/lib/whatsapp/config';
import type { SequenceStatus } from '@/lib/cart-sequence/store';
import type {
  ReminderStats,
  RemindersPayload,
  SequenceRow,
  SequenceStepRow,
} from '@/lib/cart-sequence/admin-types';

function iso(value: unknown): string {
  return new Date(value as string | Date).toISOString();
}

function mapSteps(raw: unknown): SequenceStepRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => ({
    step: Number(x.step),
    status: String(x.status),
    sentAt: x.sentAt ? iso(x.sentAt) : null,
  }));
}

function mapSequence(row: Record<string, unknown>): SequenceRow {
  return {
    id: Number(row.id),
    createdAt: iso(row.created_at),
    firstName: (row.first_name as string | null) ?? '',
    phone: (row.phone as string | null) ?? '',
    email: (row.email as string | null) ?? '',
    status: row.status as SequenceStatus,
    steps: mapSteps(row.steps),
    convertedAt: row.converted_at ? iso(row.converted_at) : null,
    nextDueAt: row.next_due_at ? iso(row.next_due_at) : null,
  };
}

function wasRecovered(seq: SequenceRow): boolean {
  if (seq.status !== 'converted' || !seq.convertedAt) return false;
  const convertedAt = seq.convertedAt;
  return seq.steps.some((s) => s.status === 'sent' && s.sentAt !== null && s.sentAt < convertedAt);
}

function computeStats(sequences: SequenceRow[]): ReminderStats {
  return {
    started: sequences.length,
    sent: sequences.reduce((n, s) => n + s.steps.filter((x) => x.status === 'sent').length, 0),
    recovered: sequences.filter(wasRecovered).length,
  };
}

function currentMode(): RemindersPayload['mode'] {
  const config = loadWhatsAppConfig();
  if (!config) return 'off';
  return config.dryRun ? 'practice' : 'on';
}

// Read-only view of the last 30 days of WhatsApp cart reminders.
export async function GET() {
  if (!(await isAdmin())) return unauthorized();

  try {
    const sequenceRows = await sql`
      SELECT s.id, s.created_at, s.first_name, s.phone, s.email, s.status, s.converted_at, s.next_due_at,
             COALESCE(
               json_agg(json_build_object('step', m.step, 'status', m.status, 'sentAt', m.sent_at)
                        ORDER BY m.step)
                 FILTER (WHERE m.step IS NOT NULL),
               '[]'::json
             ) AS steps
      FROM wa_cart_sequences s
      LEFT JOIN wa_cart_sequence_messages m ON m.sequence_id = s.id
      WHERE s.created_at >= NOW() - interval '30 days'
      GROUP BY s.id
      ORDER BY s.created_at DESC
      LIMIT 200
    `;
    const sequences = sequenceRows.map(mapSequence);
    const payload: RemindersPayload = { mode: currentMode(), stats: computeStats(sequences), sequences };
    return NextResponse.json(payload);
  } catch (error) {
    console.error('Admin WhatsApp list error:', describeError(error));
    return NextResponse.json({ error: 'שגיאה בטעינת נתוני הוואטסאפ' }, { status: 500 });
  }
}
