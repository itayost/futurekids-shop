import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import {
  MAX_ATTEMPTS,
  claimNext,
  createCampaign,
  expireStuck,
  markFailed,
  markSent,
  markTrial,
  markUnknown,
  requeue,
  skipOptedOut,
} from './campaigns';
import {
  A,
  B,
  C,
  D,
  addMessage,
  addPeople,
  optOut,
  row,
  sql,
  start,
  statusOf,
  useCampaignDb,
} from './campaigns.test-helpers';

describe('campaign claims and results', () => {
  useCampaignDb();

  it('a result changes only the row of the claim that produced it', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A);
    const id = await start(m, 1);
    const run1 = (await claimNext(false))!;
    await requeue(run1, 'timeout', 504);
    const run2 = (await claimNext(false))!;
    expect(run2.attempts).toBe(2);

    await requeue(run1, 'late', 500);
    await markFailed(run1, 'late', 1);
    await markUnknown(run1, 'late');
    await markTrial(run1);
    await markSent(run1, 'wamid.late');
    expect(await row(id, A)).toMatchObject({ status: 'sending', attempts: 2, last_error: 'timeout', error_code: 504 });

    await markSent(run2, 'wamid.A');
    expect(await row(id, A)).toMatchObject({ status: 'sent', whatsapp_message_id: 'wamid.A' });
    expect(await claimNext(false)).toBeNull();
  });

  it('a person expired to unknown is marked sent by the claim that sent the message', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A);
    const id = await start(m, 1);
    const run = (await claimNext(false))!;
    await sql`UPDATE campaign_recipients SET claimed_at = now() - interval '11 minutes' WHERE campaign_id = ${id}`;
    await expireStuck();
    expect(await statusOf(id, A)).toBe('unknown');
    await markSent({ campaignId: id, phone: A, attempts: run.attempts + 1 }, 'wamid.other');
    expect(await statusOf(id, A)).toBe('unknown');
    await markSent(run, 'wamid.A');
    expect(await row(id, A)).toMatchObject({ status: 'sent', whatsapp_message_id: 'wamid.A' });
  });

  it('markSent clears an earlier error code and note', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A);
    const id = await start(m, 1);
    const first = (await claimNext(false))!;
    await requeue(first, 'rate limited', 130429);
    expect(await row(id, A)).toMatchObject({ error_code: 130429 });
    const second = (await claimNext(false))!;
    await markSent(second, 'wamid.A');
    expect(await row(id, A)).toMatchObject({ status: 'sent', error_code: null, last_error: '' });
  });

  it('markUnknown and expireStuck clear an earlier error code', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B);
    const id = await start(m, 2);
    const a1 = (await claimNext(false))!;
    await requeue(a1, 'rate limited', 130429);
    const b1 = (await claimNext(false))!;
    await requeue(b1, 'rate limited', 130429);
    const a2 = (await claimNext(false))!;
    await markUnknown(a2, 'timed out');
    expect(await row(id, A)).toMatchObject({ status: 'unknown', error_code: null, last_error: 'timed out' });
    await claimNext(false);
    await sql`UPDATE campaign_recipients SET claimed_at = now() - interval '11 minutes' WHERE campaign_id = ${id} AND phone = ${B}`;
    await expireStuck();
    expect(await row(id, B)).toMatchObject({ status: 'unknown', error_code: null });
  });

  it('markTrial does not set a sent time', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A);
    const id = await start(m, 1, true);
    await markTrial((await claimNext(true))!);
    expect(await row(id, A)).toMatchObject({ status: 'dry_run', sent_at: null });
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
    const queued = { campaignId: id, phone: C, attempts: 0 };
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
});
