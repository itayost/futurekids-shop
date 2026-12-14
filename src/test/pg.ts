import { PGlite } from '@electric-sql/pglite';
import { NeonQueryPromise, SqlTemplate } from '@neondatabase/serverless';
import { MARKETING_SCHEMA } from '../../scripts/whatsapp-marketing-schema.mjs';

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
// and create-member-carts-table.mjs (the columns the marketing code touches).
const EXISTING_TABLES: string[] = [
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
  'campaign_recipients',
  'campaigns',
  'wa_templates',
  'wa_subscribers',
  'wa_cart_sequences',
  'wa_opt_outs',
  'club_members',
  'member_carts',
];

// An in-memory Postgres (PGlite) with the stage 2 tables and the minimal copies.
// Does not import '@/lib/db', which throws without DATABASE_URL.
export async function createTestDb(): Promise<TestDb> {
  const pg = new PGlite();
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

  for (const statement of EXISTING_TABLES) await db.exec(statement);
  for (const statement of MARKETING_SCHEMA) await db.exec(statement);
  return db;
}
