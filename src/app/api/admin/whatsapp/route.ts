import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import type { SequenceStatus } from '@/lib/cart-sequence/store';
import type {
  AdminWhatsappStats,
  OptOutRow,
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
  };
}

function mapOptOut(row: Record<string, unknown>): OptOutRow {
  return {
    phone: row.phone as string,
    reason: row.reason as string,
    optedOutAt: iso(row.opted_out_at),
  };
}

function wasRecovered(seq: SequenceRow): boolean {
  if (seq.status !== 'converted' || !seq.convertedAt) return false;
  const convertedAt = seq.convertedAt;
  return seq.steps.some((s) => s.status === 'sent' && s.sentAt !== null && s.sentAt < convertedAt);
}

function computeStats(sequences: SequenceRow[]): AdminWhatsappStats {
  return {
    started: sequences.length,
    sent: sequences.reduce((n, s) => n + s.steps.filter((x) => x.status === 'sent').length, 0),
    recovered: sequences.filter(wasRecovered).length,
  };
}

// Read-only view of the last 30 days of WhatsApp cart reminder series, and of
// the newest opt-outs whenever they happened: an opt-out never expires.
export async function GET() {
  if (!(await isAdmin())) return unauthorized();

  try {
    const sequenceRows = await sql`
      SELECT s.id, s.created_at, s.first_name, s.phone, s.email, s.status, s.converted_at,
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
    const optOutRows = await sql`
      SELECT phone, reason, opted_out_at
      FROM wa_opt_outs
      ORDER BY opted_out_at DESC
      LIMIT 500
    `;

    const sequences = sequenceRows.map(mapSequence);
    const optOuts = optOutRows.map(mapOptOut);
    return NextResponse.json({ stats: computeStats(sequences), sequences, optOuts });
  } catch (error) {
    console.error('Admin WhatsApp list error:', describeError(error));
    return NextResponse.json({ error: 'שגיאה בטעינת נתוני הוואטסאפ' }, { status: 500 });
  }
}
