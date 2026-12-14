import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import {
  claimNext,
  countAudience,
  createCampaign,
  skipOptedOut,
} from './campaigns';
import {
  A,
  B,
  C,
  D,
  E,
  F,
  addMessage,
  addPeople,
  optOut,
  phonesOf,
  row,
  sql,
  start,
  statusOf,
  useCampaignDb,
} from './campaigns.test-helpers';

describe('campaign audience and creation', () => {
  useCampaignDb();

  const countCampaigns = async () => Number((await sql`SELECT count(*) AS n FROM campaigns`)[0].n);
  const countRecipients = async () => Number((await sql`SELECT count(*) AS n FROM campaign_recipients`)[0].n);

  it('queues everyone on the list except opted-out numbers', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B, C);
    await optOut(C);
    expect(await countAudience(m)).toBe(2);
    const id = await createCampaign({ messageId: m, confirmedCount: 2, dryRun: false });
    expect(id).toEqual(expect.any(Number));
    expect(await phonesOf(id!)).toEqual([A, B]);
    expect(await statusOf(id!, A)).toBe('queued');
    expect((await row(id!, A)).first_name).toBe('n11');
    const [c] = await sql`SELECT status, dry_run, template_id FROM campaigns WHERE id = ${id}`;
    expect(c).toEqual({ status: 'sending', dry_run: false, template_id: m });
  });

  it('creates nothing when the confirmed count is off by one, is zero, or the message is not approved', async () => {
    const m = await addMessage('wa_1');
    const pending = await addMessage('wa_2', 'pending');
    await addPeople(A, B);
    expect(await createCampaign({ messageId: m, confirmedCount: 1, dryRun: false })).toBeNull();
    expect(await createCampaign({ messageId: m, confirmedCount: 3, dryRun: false })).toBeNull();
    expect(await createCampaign({ messageId: m, confirmedCount: 0, dryRun: false })).toBeNull();
    expect(await createCampaign({ messageId: pending, confirmedCount: 2, dryRun: false })).toBeNull();
    expect(await createCampaign({ messageId: 999, confirmedCount: 2, dryRun: false })).toBeNull();
    expect(await countCampaigns()).toBe(0);
    expect(await countRecipients()).toBe(0);
  });

  it('creates nothing for a zero count even when the audience is empty', async () => {
    const m = await addMessage('wa_1');
    expect(await countAudience(m)).toBe(0);
    expect(await createCampaign({ messageId: m, confirmedCount: 0, dryRun: false })).toBeNull();
    expect(await countCampaigns()).toBe(0);
  });

  it('a second identical request creates nothing', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    expect(await createCampaign({ messageId: m, confirmedCount: 2, dryRun: false })).toEqual(expect.any(Number));
    expect(await createCampaign({ messageId: m, confirmedCount: 2, dryRun: false })).toBeNull();
    expect(await countCampaigns()).toBe(1);
    expect(await countRecipients()).toBe(2);
  });

  it('a later campaign of the same message reaches only new people and people whose copy failed', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B, C, D, E);
    const first = await start(m, 5);
    await sql`UPDATE campaign_recipients SET status = 'sent' WHERE campaign_id = ${first} AND phone = ${A}`;
    await sql`UPDATE campaign_recipients SET status = 'unknown' WHERE campaign_id = ${first} AND phone = ${B}`;
    // C stays queued
    await sql`UPDATE campaign_recipients SET status = 'failed' WHERE campaign_id = ${first} AND phone = ${D}`;
    await sql`UPDATE campaign_recipients SET status = 'skipped' WHERE campaign_id = ${first} AND phone = ${E}`;
    await sql`UPDATE campaigns SET status = 'done' WHERE id = ${first}`;
    await addPeople(F);

    expect(await countAudience(m)).toBe(3);
    const second = await start(m, 3);
    expect(await phonesOf(second)).toEqual([D, E, F]);
  });

  it('a person who opted out and was skipped stays out of the audience until they rejoin', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    const first = await start(m, 2);
    await optOut(A);
    expect(await skipOptedOut()).toBe(1);
    expect(await statusOf(first, A)).toBe('skipped');
    await sql`UPDATE campaign_recipients SET status = 'sent' WHERE campaign_id = ${first} AND phone = ${B}`;
    await sql`UPDATE campaigns SET status = 'done' WHERE id = ${first}`;

    expect(await countAudience(m)).toBe(0);
    await sql`DELETE FROM wa_opt_outs WHERE phone = ${A}`; // what saveSubscriber does
    expect(await countAudience(m)).toBe(1);
    const second = await start(m, 1);
    expect(await phonesOf(second)).toEqual([A]);
  });

  it('keeps people already queued or sending in an open campaign out of the audience', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    await start(m, 2);
    await claimNext(false);
    expect(await countAudience(m)).toBe(0);
  });

  it('does not exclude people reached by a different message', async () => {
    const m1 = await addMessage('wa_1');
    const m2 = await addMessage('wa_2');
    await addPeople(A);
    const c1 = await start(m1, 1);
    await sql`UPDATE campaign_recipients SET status = 'sent' WHERE campaign_id = ${c1}`;
    expect(await countAudience(m1)).toBe(0);
    expect(await countAudience(m2)).toBe(1);
  });

  it('a trial campaign does not count as having received the message', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    const trial = await start(m, 2, true);
    expect(await claimNext(true)).not.toBeNull();
    await sql`UPDATE campaign_recipients SET status = 'dry_run' WHERE campaign_id = ${trial}`;
    await sql`UPDATE campaigns SET status = 'done' WHERE id = ${trial}`;
    expect(await countAudience(m)).toBe(2);
    const real = await createCampaign({ messageId: m, confirmedCount: 2, dryRun: false });
    expect(real).toEqual(expect.any(Number));
    expect(await phonesOf(real!)).toEqual([A, B]);
  });

  it('a trial and a real campaign of one message can be open together', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A);
    expect(await createCampaign({ messageId: m, confirmedCount: 1, dryRun: true })).toEqual(expect.any(Number));
    expect(await createCampaign({ messageId: m, confirmedCount: 1, dryRun: false })).toEqual(expect.any(Number));
  });
});
