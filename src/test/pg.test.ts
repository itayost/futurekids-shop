import { existsSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, inject } from 'vitest';
import { MARKETING_SCHEMA } from '../../scripts/whatsapp-marketing-schema.mjs';
import { createTestDb, type TestDb } from '@/test/pg';

describe('createTestDb', () => {
  // The first start in a worker is the slow one (the WASM engine); it belongs in
  // a hook, like the other database suites, not in the first test's own time.
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
  });
  beforeEach(async () => {
    await db.clear();
  });

  it('starts from the snapshot the global setup made, a file that exists', () => {
    const path = inject('pgSnapshot');
    expect(path).toMatch(/snapshot/);
    expect(existsSync(path)).toBe(true);
  });

  it('creates the tables, twice without an error, and runs the tagged sql', async () => {
    // The snapshot already holds the schema; running it again must not fail.
    for (const statement of MARKETING_SCHEMA) await db.exec(statement);
    await db.sql`INSERT INTO wa_subscribers (phone, email, consent_text) VALUES (${'+972501234567'}, ${'a@b.test'}, ${'x'})`;
    expect(await db.sql`SELECT phone, source FROM wa_subscribers`).toEqual([
      { phone: '+972501234567', source: 'popup' },
    ]);
  });

  it('refuses a second open campaign for the same message in the same mode', async () => {
    await db.sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES (${'t1'}, ${'T'}, ${'b'}, ${false}, ${'approved'})`;
    const [{ id }] = await db.sql`SELECT id FROM wa_templates WHERE name = ${'t1'}`;
    const insertCampaign = (dryRun: boolean) =>
      db.sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (${Number(id)}, ${'sending'}, ${dryRun}) RETURNING id`;

    await expect(insertCampaign(false)).resolves.toBeDefined();
    await expect(insertCampaign(false)).rejects.toThrow(/campaigns_one_open/);
    // the other mode is a different key
    await expect(insertCampaign(true)).resolves.toBeDefined();
  });

  it('composes a nested fragment with parameters inside and outside it', async () => {
    await db.sql`INSERT INTO wa_subscribers (phone, email, consent_text) VALUES
      (${'+972501111111'}, ${'one@b.test'}, ${'x'}),
      (${'+972502222222'}, ${'two@b.test'}, ${'x'}),
      (${'+972503333333'}, ${'three@b.test'}, ${'y'})`;
    const audience = db.sql`consent_text = ${'x'} AND email <> ${'two@b.test'}`;
    const rows = await db.sql`SELECT phone FROM wa_subscribers WHERE ${audience} AND phone <> ${'+972503333333'} ORDER BY phone`;
    expect(rows).toEqual([{ phone: '+972501111111' }]);
  });

  it('runs nothing until the query is awaited', async () => {
    const pending = db.sql`INSERT INTO wa_subscribers (phone, email, consent_text) VALUES (${'+972504444444'}, ${'a@b.test'}, ${'x'})`;
    expect(await db.sql`SELECT phone FROM wa_subscribers`).toEqual([]);
    await pending;
    expect(await db.sql`SELECT phone FROM wa_subscribers`).toEqual([{ phone: '+972504444444' }]);
  });

  it('clear() empties every table, including the minimal copies', async () => {
    await db.sql`INSERT INTO wa_opt_outs (phone, reason) VALUES (${'+972501111111'}, ${'stop'})`;
    await db.sql`INSERT INTO club_members (email) VALUES (${'a@b.test'})`;
    await db.sql`INSERT INTO member_carts (email, items, total) VALUES (${'a@b.test'}, ${'[]'}::jsonb, ${0})`;
    await db.sql`INSERT INTO wa_cart_sequences (order_id, phone, email, items, restore_token, consent_text, status)
      VALUES (${'o1'}, ${'+972501111111'}, ${'a@b.test'}, ${'[]'}::jsonb, ${'tok'}, ${'x'}, ${'active'})`;
    await db.sql`INSERT INTO wa_subscribers (phone, email, consent_text) VALUES (${'+972501111111'}, ${'a@b.test'}, ${'x'})`;
    await db.sql`INSERT INTO wa_subscriber_emails (phone, email) VALUES (${'+972501111111'}, ${'a@b.test'})`;
    await db.sql`INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES (${'t1'}, ${'T'}, ${'b'}, ${false}, ${'approved'})`;
    await db.sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (${1}, ${'sending'}, ${false})`;
    await db.sql`INSERT INTO campaign_recipients (campaign_id, phone) VALUES (${1}, ${'+972501111111'})`;

    await db.clear();

    const counts = await db.sql`SELECT
      (SELECT count(*) FROM wa_opt_outs) AS opt_outs,
      (SELECT count(*) FROM club_members) AS members,
      (SELECT count(*) FROM member_carts) AS carts,
      (SELECT count(*) FROM wa_cart_sequences) AS sequences,
      (SELECT count(*) FROM wa_subscribers) AS subscribers,
      (SELECT count(*) FROM wa_subscriber_emails) AS emails,
      (SELECT count(*) FROM wa_templates) AS templates,
      (SELECT count(*) FROM campaigns) AS campaigns,
      (SELECT count(*) FROM campaign_recipients) AS recipients`;
    expect(Object.values(counts[0]).map(Number)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
