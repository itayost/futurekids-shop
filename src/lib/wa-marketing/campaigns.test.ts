import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import {
  MAX_ATTEMPTS,
  claimNext,
  countAudience,
  createCampaign,
  expireStuck,
  finishDrained,
  listCampaigns,
  markFailed,
  markSent,
  markTrial,
  markUnknown,
  pauseCampaign,
  requeue,
  resumeCampaign,
  skipOptedOut,
  usedInLastDay,
} from './campaigns';

const A = '+972501111111';
const B = '+972502222222';
const C = '+972503333333';
const D = '+972504444444';
const E = '+972505555555';
const F = '+972506666666';

describe('campaign store', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
  });

  const sql = (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v);

  async function addMessage(name: string, status = 'approved', usesName = true): Promise<number> {
    const rows = await sql`
      INSERT INTO wa_templates (name, title, body, uses_name, image_url, status)
      VALUES (${name}, ${'title ' + name}, 'body', ${usesName}, ${'https://blob.example.test/' + name + '.png'}, ${status})
      RETURNING id`;
    return Number(rows[0].id);
  }
  async function addPeople(...phones: string[]) {
    for (const phone of phones) {
      await sql`INSERT INTO wa_subscribers (phone, first_name, email, consent_text)
                VALUES (${phone}, ${'n' + phone.slice(-2)}, ${phone + '@x.test'}, 'consent')`;
    }
  }
  const optOut = (phone: string) => sql`INSERT INTO wa_opt_outs (phone, reason) VALUES (${phone}, 'test')`;
  async function statusOf(campaignId: number, phone: string): Promise<string> {
    const rows = await sql`SELECT status FROM campaign_recipients WHERE campaign_id = ${campaignId} AND phone = ${phone}`;
    return rows[0].status as string;
  }
  async function row(campaignId: number, phone: string) {
    return (await sql`SELECT * FROM campaign_recipients WHERE campaign_id = ${campaignId} AND phone = ${phone}`)[0];
  }
  async function phonesOf(campaignId: number): Promise<string[]> {
    const rows = await sql`SELECT phone FROM campaign_recipients WHERE campaign_id = ${campaignId} ORDER BY phone`;
    return rows.map((r) => r.phone as string);
  }
  async function start(messageId: number, count: number, dryRun = false): Promise<number> {
    const id = await createCampaign({ messageId, confirmedCount: count, dryRun });
    if (id === null) throw new Error('test setup: campaign was not created');
    return id;
  }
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

  it('never hands out a number that opted out after the campaign started', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    const id = await start(m, 2);
    await optOut(A);
    const got = await claimNext(false);
    expect(got?.phone).toBe(B);
    expect(await claimNext(false)).toBeNull();
    expect(await statusOf(id, A)).toBe('queued');
    expect(await skipOptedOut()).toBe(1);
    expect(await statusOf(id, A)).toBe('skipped');
    expect(await skipOptedOut()).toBe(0);
  });

  it('never hands out the same person twice', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B, C);
    await start(m, 3);
    const seen: string[] = [];
    const results = await Promise.all([claimNext(false), claimNext(false), claimNext(false), claimNext(false)]);
    for (const r of results) if (r) seen.push(r.phone);
    expect(seen.sort()).toEqual([A, B, C]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(await claimNext(false)).toBeNull();
  });

  it('one call moves exactly one row to sending, with several messages, campaigns and people', async () => {
    const m1 = await addMessage('wa_1');
    const m2 = await addMessage('wa_2');
    const m3 = await addMessage('wa_3');
    await addPeople(A, B, C, D);
    await start(m1, 4);
    await start(m2, 4);
    await start(m3, 4, true);
    for (let i = 1; i <= 8; i++) {
      const got = await claimNext(false);
      expect(got).not.toBeNull();
      const [{ n }] = await sql`SELECT count(*) AS n FROM campaign_recipients WHERE status = 'sending'`;
      expect(Number(n)).toBe(i);
    }
    expect(await claimNext(false)).toBeNull();
    const [{ n }] = await sql`SELECT count(*) AS n FROM campaign_recipients WHERE status = 'queued'`;
    expect(Number(n)).toBe(4);
  });

  it('hands out the oldest campaign first, then people with fewer attempts', async () => {
    const m1 = await addMessage('wa_1');
    const m2 = await addMessage('wa_2');
    await addPeople(A, B);
    const first = await start(m1, 2);
    const later = await start(m2, 2);
    await sql`UPDATE campaigns SET created_at = now() - interval '1 hour' WHERE id = ${first}`;
    await sql`UPDATE campaigns SET created_at = now() WHERE id = ${later}`;
    const one = await claimNext(false);
    expect(one).toMatchObject({ campaignId: first, phone: A, attempts: 1 });
    const two = await claimNext(false);
    expect(two).toMatchObject({ campaignId: first, phone: B });
  });

  it('returns what the sender needs about the person and the message', async () => {
    const m = await addMessage('wa_1', 'approved', false);
    await addPeople(A);
    const id = await start(m, 1);
    expect(await claimNext(false)).toEqual({
      campaignId: id,
      phone: A,
      firstName: 'n11',
      templateName: 'wa_1',
      usesName: false,
      imageUrl: 'https://blob.example.test/wa_1.png',
      attempts: 1,
    });
    const claimed = await row(id, A);
    expect(claimed.status).toBe('sending');
    expect(claimed.claimed_at).not.toBeNull();
  });

  it('a trial campaign is claimed only in dry run, a real one only outside it', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    await createCampaign({ messageId: m, confirmedCount: 2, dryRun: true });
    expect(await claimNext(false)).toBeNull();
    expect(await claimNext(true)).not.toBeNull();

    const m2 = await addMessage('wa_2');
    await createCampaign({ messageId: m2, confirmedCount: 2, dryRun: false });
    expect((await claimNext(false))?.templateName).toBe('wa_2');
  });

  it('hands out nothing from a paused campaign, and continues after resume', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    const id = await start(m, 2);
    expect(await pauseCampaign(id, 'no payment method')).toBe(true);
    expect(await claimNext(false)).toBeNull();
    expect(await pauseCampaign(id, 'again')).toBe(false);
    const [paused] = await sql`SELECT status, note FROM campaigns WHERE id = ${id}`;
    expect(paused).toEqual({ status: 'paused', note: 'no payment method' });

    expect(await resumeCampaign(id)).toBe(true);
    expect(await resumeCampaign(id)).toBe(false);
    const [resumed] = await sql`SELECT status, note FROM campaigns WHERE id = ${id}`;
    expect(resumed).toEqual({ status: 'sending', note: '' });
    expect((await claimNext(false))?.phone).toBe(A);
  });

  it('pause and resume change nothing for a finished campaign or an unknown id', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A);
    const id = await start(m, 1);
    await sql`UPDATE campaigns SET status = 'done' WHERE id = ${id}`;
    expect(await pauseCampaign(id, 'x')).toBe(false);
    expect(await resumeCampaign(id)).toBe(false);
    expect(await pauseCampaign(12345, 'x')).toBe(false);
    expect(await resumeCampaign(12345)).toBe(false);
    const [c] = await sql`SELECT status, note FROM campaigns WHERE id = ${id}`;
    expect(c).toEqual({ status: 'done', note: '' });
  });

  it('a person stuck in sending for 11 minutes becomes unknown and is never claimed again', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A);
    const id = await start(m, 1);
    await claimNext(false);
    await sql`UPDATE campaign_recipients SET claimed_at = now() - interval '9 minutes' WHERE campaign_id = ${id}`;
    expect(await expireStuck()).toBe(0);
    expect(await statusOf(id, A)).toBe('sending');
    await sql`UPDATE campaign_recipients SET claimed_at = now() - interval '11 minutes' WHERE campaign_id = ${id}`;
    expect(await expireStuck()).toBe(1);
    expect(await statusOf(id, A)).toBe('unknown');
    expect(await claimNext(false)).toBeNull();
    expect(await expireStuck()).toBe(0);
  });

  it('expires stuck people of paused and trial campaigns too', async () => {
    const m = await addMessage('wa_1');
    const m2 = await addMessage('wa_2');
    await addPeople(A);
    const real = await start(m, 1);
    const trial = await start(m2, 1, true);
    await claimNext(false);
    await claimNext(true);
    await pauseCampaign(real, 'x');
    await sql`UPDATE campaign_recipients SET claimed_at = now() - interval '11 minutes'`;
    expect(await expireStuck()).toBe(2);
    expect(await statusOf(real, A)).toBe('unknown');
    expect(await statusOf(trial, A)).toBe('unknown');
  });

  it('requeue goes to the back of the queue, and the third attempt fails instead', async () => {
    expect(MAX_ATTEMPTS).toBe(3);
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    const id = await start(m, 2);

    const a1 = await claimNext(false);
    expect(a1).toMatchObject({ phone: A, attempts: 1 });
    await requeue(a1!, 'timeout', 504);
    expect(await row(id, A)).toMatchObject({ status: 'queued', attempts: 1, error_code: 504, last_error: 'timeout' });

    const b = await claimNext(false);
    expect(b).toMatchObject({ phone: B, attempts: 1 });
    await requeue(b!, 'timeout', 504);

    const a2 = await claimNext(false);
    expect(a2).toMatchObject({ phone: A, attempts: 2 });
    await requeue(a2!, 'timeout', 504);
    expect(await statusOf(id, A)).toBe('queued');

    const b2 = await claimNext(false);
    expect(b2).toMatchObject({ phone: B, attempts: 2 });

    const a3 = await claimNext(false);
    expect(a3).toMatchObject({ phone: A, attempts: 3 });
    await requeue(a3!, 'still down', 503);
    expect(await row(id, A)).toMatchObject({ status: 'failed', attempts: 3, error_code: 503, last_error: 'still down' });
    expect(await claimNext(false)).toBeNull();
  });

  it('a late requeue does not bring back a person already marked unknown, sent or failed', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B, C);
    const id = await start(m, 3);
    const a = (await claimNext(false))!;
    const b = (await claimNext(false))!;
    const c = (await claimNext(false))!;
    await markUnknown(a, 'timed out');
    await markSent(b, 'wamid.B');
    await markFailed(c, 'rejected', 131026);

    await requeue(a, 'late', 500);
    await requeue(b, 'late', 500);
    await requeue(c, 'late', 500);
    expect(await row(id, A)).toMatchObject({ status: 'unknown', last_error: 'timed out' });
    expect(await row(id, B)).toMatchObject({ status: 'sent', error_code: null });
    expect(await row(id, C)).toMatchObject({ status: 'failed', last_error: 'rejected', error_code: 131026 });
    expect(await claimNext(false)).toBeNull();
  });

  it('markTrial, markFailed and markUnknown change only a person who is sending', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B, C);
    const id = await start(m, 3);
    const a = (await claimNext(false))!;
    await markTrial(a);
    expect(await statusOf(id, A)).toBe('dry_run');
    await markFailed(a, 'x', 1);
    await markUnknown(a, 'x');
    expect(await statusOf(id, A)).toBe('dry_run');

    // a person still queued is untouched too
    const queued = { campaignId: id, phone: C };
    await markFailed(queued, 'x', 1);
    await markUnknown(queued, 'x');
    await markTrial(queued);
    await markSent(queued, 'wamid.C');
    expect(await statusOf(id, C)).toBe('queued');
  });

  it('markSent stores the message id and time, and applies to sending or unknown, but not to failed', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B, C);
    const id = await start(m, 3);
    const a = (await claimNext(false))!;
    const b = (await claimNext(false))!;
    const c = (await claimNext(false))!;

    await markSent(a, 'wamid.A');
    expect(await row(id, A)).toMatchObject({ status: 'sent', whatsapp_message_id: 'wamid.A' });
    expect((await row(id, A)).sent_at).not.toBeNull();

    await markUnknown(b, 'timed out');
    await markSent(b, 'wamid.B');
    expect(await row(id, B)).toMatchObject({ status: 'sent', whatsapp_message_id: 'wamid.B' });

    await markFailed(c, 'rejected', 5);
    await markSent(c, 'wamid.C');
    expect(await row(id, C)).toMatchObject({ status: 'failed', whatsapp_message_id: null });
  });

  it('markFailed and markUnknown store the note and the code', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    const id = await start(m, 2);
    const a = (await claimNext(false))!;
    const b = (await claimNext(false))!;
    await markFailed(a, 'bad number', null);
    await markUnknown(b, 'timed out');
    expect(await row(id, A)).toMatchObject({ status: 'failed', last_error: 'bad number', error_code: null });
    expect(await row(id, B)).toMatchObject({ status: 'unknown', last_error: 'timed out' });
  });

  it('skipOptedOut covers queued people of paused campaigns, and leaves finished ones and other statuses alone', async () => {
    const m1 = await addMessage('wa_1');
    const m2 = await addMessage('wa_2');
    await addPeople(A, B);
    const open = await start(m1, 2);
    const doneCampaign = await start(m2, 2);
    await sql`UPDATE campaigns SET status = 'done' WHERE id = ${doneCampaign}`;
    await pauseCampaign(open, 'x');
    await sql`UPDATE campaign_recipients SET status = 'sent' WHERE campaign_id = ${open} AND phone = ${B}`;
    await optOut(A);
    await optOut(B);
    expect(await skipOptedOut()).toBe(1);
    expect(await statusOf(open, A)).toBe('skipped');
    expect(await statusOf(open, B)).toBe('sent');
    expect(await statusOf(doneCampaign, A)).toBe('queued');
  });

  it('finishes a campaign only when nobody is queued or sending', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    const id = await start(m, 2);
    const campaign = async () => (await sql`SELECT status, finished_at FROM campaigns WHERE id = ${id}`)[0];

    await finishDrained(false);
    expect((await campaign()).status).toBe('sending');

    const a = (await claimNext(false))!;
    await markSent(a, 'wamid.A');
    await finishDrained(false);
    expect((await campaign()).status).toBe('sending');

    const b = (await claimNext(false))!;
    await finishDrained(false);
    expect((await campaign()).status).toBe('sending'); // the last person is still sending

    await finishDrained(true); // wrong mode: untouched
    expect((await campaign()).status).toBe('sending');

    await markSent(b, 'wamid.B');
    await finishDrained(false);
    const done = await campaign();
    expect(done.status).toBe('done');
    expect(done.finished_at).not.toBeNull();
  });

  it('finishDrained leaves a paused campaign alone and keeps its first finish time', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A);
    const id = await start(m, 1);
    await sql`UPDATE campaign_recipients SET status = 'skipped' WHERE campaign_id = ${id}`;
    await pauseCampaign(id, 'x');
    await finishDrained(false);
    expect((await sql`SELECT status FROM campaigns WHERE id = ${id}`)[0].status).toBe('paused');
    await resumeCampaign(id);
    await finishDrained(false);
    const [first] = await sql`SELECT status, finished_at FROM campaigns WHERE id = ${id}`;
    expect(first.status).toBe('done');
    await finishDrained(false);
    const [second] = await sql`SELECT finished_at FROM campaigns WHERE id = ${id}`;
    expect(second.finished_at).toEqual(first.finished_at);
  });

  it('counts a day of use by claim time and mode, and not people put back in the queue', async () => {
    const m = await addMessage('wa_1');
    const m2 = await addMessage('wa_2');
    await addPeople(A, B, C, D);
    const id = await start(m, 4);
    await start(m2, 4, true);
    expect(await usedInLastDay(false)).toBe(0);

    const a = (await claimNext(false))!; // sending
    const b = (await claimNext(false))!;
    const c = (await claimNext(false))!;
    await markSent(b, 'wamid.B');
    await markUnknown(c, 'x');
    expect(await usedInLastDay(false)).toBe(3);
    await requeue(a, 'again', 500);
    expect(await usedInLastDay(false)).toBe(2);
    expect(await usedInLastDay(true)).toBe(0);

    const t = (await claimNext(true))!;
    await markTrial(t);
    expect(await usedInLastDay(true)).toBe(1);
    expect(await usedInLastDay(false)).toBe(2);

    await sql`UPDATE campaign_recipients SET claimed_at = now() - interval '25 hours' WHERE campaign_id = ${id} AND phone = ${b.phone}`;
    expect(await usedInLastDay(false)).toBe(1);
  });

  it('lists campaigns newest first with the message title and zero for empty counts', async () => {
    const m1 = await addMessage('wa_1');
    const m2 = await addMessage('wa_2');
    await addPeople(A, B, C);
    const first = await start(m1, 3);
    const second = await start(m2, 3, true);

    const a = (await claimNext(false))!;
    await markSent(a, 'wamid.A');
    const b = (await claimNext(false))!;
    await markFailed(b, 'x', 1);
    await sql`UPDATE campaign_recipients SET status = 'skipped' WHERE campaign_id = ${first} AND status = 'queued'`;
    const c = (await claimNext(true))!;
    await markUnknown(c, 'x');
    await pauseCampaign(second, 'stopped');

    const list = await listCampaigns();
    expect(list.map((r) => r.id)).toEqual([second, first]);
    expect(list[1]).toEqual({
      id: first,
      messageId: m1,
      title: 'title wa_1',
      status: 'sending',
      dryRun: false,
      note: '',
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      counts: { waiting: 0, sent: 1, trial: 0, failed: 1, unknown: 0, skipped: 1 },
    });
    expect(list[0]).toMatchObject({
      status: 'paused',
      dryRun: true,
      note: 'stopped',
      counts: { waiting: 2, sent: 0, trial: 0, failed: 0, unknown: 1, skipped: 0 },
    });
  });

  it('counts queued and sending people as waiting, and trial people as trial', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B, C);
    await start(m, 3, true);
    const a = (await claimNext(true))!;
    await markTrial(a);
    await claimNext(true);
    const [row0] = await listCampaigns();
    expect(row0.counts).toEqual({ waiting: 2, sent: 0, trial: 1, failed: 0, unknown: 0, skipped: 0 });
  });

  it('lists at most 50 campaigns', async () => {
    for (let i = 0; i < 52; i++) {
      const m = await addMessage('wa_' + i);
      await sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (${m}, 'done', false)`;
    }
    expect(await listCampaigns()).toHaveLength(50);
  });
});
