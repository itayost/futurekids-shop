import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { inject } from 'vitest';
import { NeonQueryPromise, SqlTemplate } from '@neondatabase/serverless';

type Row = Record<string, unknown>;

// The call shape of `sql` in '@/lib/db'. Fragments nest, as in the Neon driver:
// sql`... ${sql`AND x = ${1}`} ...`. Nothing runs until the result is awaited.
export type TaggedSql = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => NeonQueryPromise<false, false, Row[]>;

export interface TestDb {
  sql: TaggedSql;
  exec(text: string): Promise<void>;
  clear(): Promise<void>;
}

// Minimal copies of tables that other scripts create, with the same types and
// constraints as scripts/create-whatsapp-tables.mjs, create-club-members-table.mjs
// and create-member-carts-table.mjs (the columns the marketing code touches), and
// of the orders table.
export const EXISTING_TABLES: string[] = [
  `CREATE TABLE IF NOT EXISTS orders (
    id         text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    email      text NOT NULL,
    first_name text NOT NULL DEFAULT '',
    last_name  text NOT NULL DEFAULT '',
    phone      text NOT NULL DEFAULT '',
    status     text NOT NULL DEFAULT 'PAID',
    created_at timestamptz NOT NULL DEFAULT now(),
    address text NOT NULL DEFAULT '',
    city text NOT NULL DEFAULT '',
    total numeric NOT NULL DEFAULT 0,
    paid_at timestamptz,
    shipped_at timestamptz,
    exported_at timestamptz,
    shipping_method text,
    shipping_cost numeric,
    pickup_point_code text,
    pickup_point_name text,
    bundle_discount numeric,
    bundle_name text,
    coupon_code text,
    coupon_discount numeric
  )`,
  `CREATE TABLE IF NOT EXISTS order_items (
    id           text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    order_id     text NOT NULL REFERENCES orders (id),
    product_id   text NOT NULL,
    product_name text NOT NULL,
    quantity     int NOT NULL,
    price        numeric NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS wa_opt_outs (
    phone        text PRIMARY KEY,
    reason       text NOT NULL,
    raw_message  text NOT NULL DEFAULT '',
    opted_out_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS wa_cart_sequences (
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
  )`,
  `CREATE TABLE IF NOT EXISTS club_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE NOT NULL,
    first_name text,
    created_at timestamptz NOT NULL DEFAULT now(),
    unsubscribed_at timestamptz,
    welcome_sent_at timestamptz
  )`,
  `CREATE TABLE IF NOT EXISTS member_carts (
    email text PRIMARY KEY,
    items jsonb NOT NULL,
    total numeric NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    reminder_sent_at timestamptz
  )`,
];

const TABLES = [
  'email_campaign_recipients',
  'email_campaigns',
  'email_bounces',
  'campaign_recipients',
  'campaigns',
  'wa_templates',
  'wa_subscriber_emails',
  'wa_subscribers',
  'wa_cart_sequences',
  'wa_opt_outs',
  'club_members',
  'member_carts',
  'order_items',
  'orders',
];

// An in-memory Postgres (PGlite) with the stage 2 tables and the minimal copies,
// loaded from the snapshot that src/test/global-setup.ts built once for the run
// (about 90 ms, against about 700 ms to run the schema). Does not import
// '@/lib/db', which throws without DATABASE_URL.
export async function createTestDb(): Promise<TestDb> {
  const dump = await readFile(inject('pgSnapshot'));
  const pg = new PGlite({ loadDataDir: new Blob([dump]) });
  await pg.waitReady;

  const execute = async (queryData: unknown): Promise<Row[]> => {
    const { query, params } =
      queryData instanceof SqlTemplate
        ? queryData.toParameterizedQuery()
        : (queryData as { query: string; params: unknown[] });
    const result = await pg.query<Row>(query, params);
    return result.rows;
  };

  const sql: TaggedSql = (strings, ...values) =>
    new NeonQueryPromise<false, false, Row[]>(
      execute as ConstructorParameters<typeof NeonQueryPromise<false, false, Row[]>>[0],
      new SqlTemplate(strings, values),
    );

  const db: TestDb = {
    sql,
    async exec(text) {
      await pg.exec(text);
    },
    async clear() {
      await pg.exec(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
    },
  };

  return db;
}
