// WhatsApp reminder tables: opt-outs, inbound message log, cart reminder
// sequences and their per-step messages, plus the consent flag on orders.
// Idempotent.
// Run: node --env-file=.env.local scripts/create-whatsapp-tables.mjs
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL not set');
const sql = neon(url);

await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS wa_reminder_consent boolean NOT NULL DEFAULT false`;

await sql`
  CREATE TABLE IF NOT EXISTS wa_opt_outs (
    phone        text PRIMARY KEY,
    reason       text NOT NULL,
    raw_message  text NOT NULL DEFAULT '',
    opted_out_at timestamptz NOT NULL DEFAULT now()
  )
`;

await sql`
  CREATE TABLE IF NOT EXISTS wa_inbound_messages (
    wamid        text PRIMARY KEY,
    phone        text NOT NULL,
    message_type text NOT NULL DEFAULT '',
    received_at  timestamptz NOT NULL DEFAULT now()
  )
`;

await sql`
  CREATE TABLE IF NOT EXISTS wa_cart_sequences (
    id            bigserial PRIMARY KEY,
    order_id      text NOT NULL,
    phone         text NOT NULL,
    email         text NOT NULL,
    first_name    text NOT NULL DEFAULT '',
    items         jsonb NOT NULL,
    restore_token text NOT NULL UNIQUE,
    consent_text  text NOT NULL,
    status        text NOT NULL CHECK (status IN
                    ('active','converted','opted_out','cancelled','expired','done','failed')),
    note          text NOT NULL DEFAULT '',
    next_step     int NOT NULL DEFAULT 1,
    next_due_at   timestamptz,
    claimed_at    timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    converted_at  timestamptz
  )
`;
await sql`
  CREATE UNIQUE INDEX IF NOT EXISTS wa_cart_sequences_one_active_per_phone
    ON wa_cart_sequences (phone) WHERE status = 'active'
`;
await sql`
  CREATE INDEX IF NOT EXISTS wa_cart_sequences_due
    ON wa_cart_sequences (next_due_at) WHERE status = 'active'
`;
await sql`CREATE INDEX IF NOT EXISTS wa_cart_sequences_order ON wa_cart_sequences (order_id)`;
await sql`CREATE INDEX IF NOT EXISTS wa_cart_sequences_email ON wa_cart_sequences (LOWER(email))`;

await sql`
  CREATE TABLE IF NOT EXISTS wa_cart_sequence_messages (
    sequence_id         bigint NOT NULL REFERENCES wa_cart_sequences (id) ON DELETE CASCADE,
    step                int NOT NULL,
    status              text NOT NULL CHECK (status IN ('pending','sent','dry_run','failed')),
    whatsapp_message_id text,
    attempts            int NOT NULL DEFAULT 0,
    last_error          text NOT NULL DEFAULT '',
    sent_at             timestamptz,
    updated_at          timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (sequence_id, step)
  )
`;

console.log('WhatsApp tables and orders.wa_reminder_consent ready');
