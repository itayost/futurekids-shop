import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import {
  cancelLeftBehind,
  claimNext,
  countAudience,
  expireStuck,
  finishCampaign,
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
import {
  A,
  B,
  C,
  D,
  addMessage,
  addPeople,
  optOut,
  sql,
  start,
  statusOf,
  useCampaignDb,
} from './campaigns.test-helpers';

describe('campaign housekeeping and list', () => {
  useCampaignDb();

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

  describe('ending a stopped campaign early', () => {
    it('keeps what was sent, and the people who waited got nothing and can be reached later', async () => {
      const m = await addMessage('wa_1');
      await addPeople(A, B, C);
      const id = await start(m, 3);
      await markSent((await claimNext(false))!, 'wamid.A');
      await pauseCampaign(id, 'no payment method');

      expect(await finishCampaign(id)).toBe(true);
      const [ended] = await listCampaigns();
      expect(ended).toMatchObject({ status: 'done', note: '', finishedAt: expect.stringMatching(/^\d{4}-/) });
      expect(ended.counts).toMatchObject({ waiting: 0, sent: 1, cancelled: 2 });
      expect(await claimNext(false)).toBeNull();
      expect(await countAudience(m)).toBe(2);
    });

    it('lets go of someone who came back to the queue in the moment it ended', async () => {
      const m = await addMessage('wa_1');
      await addPeople(A, B);
      const id = await start(m, 2);
      await markSent((await claimNext(false))!, 'wamid.A');
      await pauseCampaign(id, '');
      await finishCampaign(id);
      await sql`UPDATE campaign_recipients SET status = 'queued' WHERE status = 'cancelled'`;
      expect(await countAudience(m)).toBe(0);

      expect(await cancelLeftBehind()).toBe(1);
      expect((await listCampaigns())[0].counts).toMatchObject({ waiting: 0, sent: 1, cancelled: 1 });
      expect(await countAudience(m)).toBe(1);
      expect(await cancelLeftBehind()).toBe(0);
    });

    it('lets go of nobody in a campaign that is open', async () => {
      await addPeople(A);
      const id = await start(await addMessage('wa_1'), 1);
      expect(await cancelLeftBehind()).toBe(0);
      await pauseCampaign(id, '');
      expect(await cancelLeftBehind()).toBe(0);
    });

    it('ends only a campaign that is stopped', async () => {
      const m = await addMessage('wa_1');
      await addPeople(A);
      const id = await start(m, 1);
      expect(await finishCampaign(id)).toBe(false);
      expect(await finishCampaign(9999)).toBe(false);
      expect(await statusOf(id, A)).toBe('queued');

      await pauseCampaign(id, '');
      expect(await finishCampaign(id)).toBe(true);
      expect(await finishCampaign(id)).toBe(false);
    });

    it('ends one that nobody waits in any more', async () => {
      const m = await addMessage('wa_1');
      await addPeople(A);
      const id = await start(m, 1);
      const a = (await claimNext(false))!;
      await pauseCampaign(id, '');
      await markSent(a, 'wamid.A');
      expect(await finishCampaign(id)).toBe(true);
      expect((await listCampaigns())[0].status).toBe('done');
    });

    it('a send that was under way and has to be repeated is not queued again', async () => {
      const m = await addMessage('wa_1');
      await addPeople(A);
      const id = await start(m, 1);
      const a = (await claimNext(false))!;
      await pauseCampaign(id, '');
      await finishCampaign(id);
      await requeue(a, 'rate limited', 130429);
      expect(await statusOf(id, A)).toBe('cancelled');
      expect(await countAudience(m)).toBe(1);
    });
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
      finishedAt: null,
      settling: false,
      counts: { waiting: 0, sent: 1, trial: 0, failed: 1, unknown: 0, skipped: 1, cancelled: 0 },
    });
    expect(list[0]).toMatchObject({
      status: 'paused',
      dryRun: true,
      note: 'stopped',
      counts: { waiting: 2, sent: 0, trial: 0, failed: 0, unknown: 1, skipped: 0, cancelled: 0 },
    });
  });

  it('a campaign is settling for the 10 minutes after it finished, while late reports can still come', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A);
    const id = await start(m, 1);
    const settling = async () => (await listCampaigns())[0].settling;
    expect(await settling()).toBe(false);

    await markSent((await claimNext(false))!, 'wamid.A');
    await finishDrained(false);
    expect(await settling()).toBe(true);
    await sql`UPDATE campaigns SET finished_at = now() - interval '9 minutes' WHERE id = ${id}`;
    expect(await settling()).toBe(true);
    await sql`UPDATE campaigns SET finished_at = now() - interval '10 minutes' WHERE id = ${id}`;
    expect(await settling()).toBe(false);
    await sql`UPDATE campaigns SET finished_at = NULL WHERE id = ${id}`;
    expect(await settling()).toBe(false);
    await sql`UPDATE campaigns SET status = 'paused', finished_at = now() WHERE id = ${id}`;
    expect(await settling()).toBe(false);
  });

  it('counts queued and sending people as waiting, and trial people as trial', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B, C);
    await start(m, 3, true);
    const a = (await claimNext(true))!;
    await markTrial(a);
    await claimNext(true);
    const [row0] = await listCampaigns();
    expect(row0.counts).toEqual({ waiting: 2, sent: 0, trial: 1, failed: 0, unknown: 0, skipped: 0, cancelled: 0 });
  });

  it('lists every campaign, also after many of them', async () => {
    for (let i = 0; i < 52; i++) {
      const m = await addMessage('wa_' + i);
      await sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (${m}, 'done', false)`;
    }
    expect(await listCampaigns()).toHaveLength(52);
  });
});
