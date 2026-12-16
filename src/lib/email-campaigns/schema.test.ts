import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EMAIL_CAMPAIGN_SCHEMA } from '../../../scripts/email-campaign-schema.mjs';
import { createTestDb, type TestDb } from '@/test/pg';

describe('email campaign tables', () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
  });
  beforeEach(async () => {
    await db.clear();
  });

  it('allows only one open campaign at a time', async () => {
    const { sql } = db;
    await sql`INSERT INTO email_campaigns (status) VALUES ('sending')`;
    await expect(sql`INSERT INTO email_campaigns (status) VALUES ('paused')`).rejects.toThrow();
    await sql`INSERT INTO email_campaigns (status) VALUES ('done'), ('draft')`;
  });

  it('rejects an unknown recipient status', async () => {
    const { sql } = db;
    const [{ id }] = await sql`INSERT INTO email_campaigns DEFAULT VALUES RETURNING id`;
    await expect(
      sql`INSERT INTO email_campaign_recipients (campaign_id, email, status) VALUES (${id}, 'a@x.test', 'lost')`,
    ).rejects.toThrow();
  });

  it('gives a new campaign its defaults and removes recipients with it', async () => {
    const { sql } = db;
    const [row] = await sql`INSERT INTO email_campaigns DEFAULT VALUES RETURNING *`;
    expect(row).toMatchObject({ status: 'draft', revision: 1, dry_run: false, subject: '', audience: null, bounce_guard_from: null });
    await sql`INSERT INTO email_campaign_recipients (campaign_id, email) VALUES (${row.id}, 'a@x.test')`;
    expect(await sql`SELECT status, attempts FROM email_campaign_recipients`).toEqual([
      { status: 'queued', attempts: 0 },
    ]);
    await sql`DELETE FROM email_campaigns WHERE id = ${row.id}`;
    expect(await sql`SELECT 1 FROM email_campaign_recipients`).toEqual([]);
  });

  it('refuses an unknown audience and a repeated bounce address', async () => {
    const { sql } = db;
    await expect(sql`INSERT INTO email_campaigns (audience) VALUES ('everyone')`).rejects.toThrow();
    await sql`INSERT INTO email_bounces (email, source) VALUES ('a@x.test', 'resend')`;
    await expect(sql`INSERT INTO email_bounces (email, source) VALUES ('a@x.test', 'resend')`).rejects.toThrow();
  });

  it('can be applied again without an error', async () => {
    for (const statement of EMAIL_CAMPAIGN_SCHEMA) await db.exec(statement);
  });

  it('adds bounce_guard_from to a table made before it existed', async () => {
    const { sql } = db;
    await db.exec('ALTER TABLE email_campaigns DROP COLUMN bounce_guard_from');
    for (const statement of EMAIL_CAMPAIGN_SCHEMA) await db.exec(statement);
    const [column] = await sql`
      SELECT data_type, is_nullable FROM information_schema.columns
      WHERE table_name = 'email_campaigns' AND column_name = 'bounce_guard_from'`;
    expect(column).toEqual({ data_type: 'timestamp with time zone', is_nullable: 'YES' });
  });
});
