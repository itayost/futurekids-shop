import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import {
  BOUNCE_GUARD,
  PAUSE_NOTE,
  UNKNOWN_NOTE,
  buttonTarget,
  claimBatch,
  emailResults,
  expireStuck,
  finishDrained,
  markSent,
  openCampaign,
  pauseCampaign,
  pauseIfBouncing,
  recordClick,
  recordUnsubscribe,
  resumeCampaign,
  skipRefused,
  stopCampaign,
} from './campaigns';
import {
  DEFAULT_CONTENT,
  addBounce,
  addDraft,
  addMember,
  addMembers,
  campaignRow,
  recipientRow,
  sql,
  startEmail,
  useEmailDb,
} from './campaigns.test-helpers';

describe('email campaign housekeeping and results', () => {
  useEmailDb();

  /** Marks the first `count` people of the campaign, by address, with `status`. */
  async function setStatus(id: number, count: number, status: string): Promise<void> {
    await sql`
      UPDATE email_campaign_recipients SET status = ${status}
      WHERE campaign_id = ${id} AND email IN (
        SELECT email FROM email_campaign_recipients WHERE campaign_id = ${id} ORDER BY email LIMIT ${count}::int)`;
  }

  async function bounce(id: number, count: number): Promise<void> {
    await sql`
      UPDATE email_campaign_recipients SET bounced_at = now()
      WHERE campaign_id = ${id} AND email IN (
        SELECT email FROM email_campaign_recipients
        WHERE campaign_id = ${id} AND bounced_at IS NULL ORDER BY email LIMIT ${count}::int)`;
  }

  describe('housekeeping', () => {
    it('a row stuck in sending for more than 10 minutes becomes unknown, never queued', async () => {
      await addMember('a@x.test');
      await addMember('b@x.test');
      const id = await startEmail(2);
      await claimBatch(100, false);
      await sql`UPDATE email_campaign_recipients SET claimed_at = now() - interval '11 minutes' WHERE email = 'a@x.test'`;
      await sql`UPDATE email_campaign_recipients SET claimed_at = now() - interval '9 minutes' WHERE email = 'b@x.test'`;

      expect(await expireStuck()).toBe(1);
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({ status: 'unknown', last_error: UNKNOWN_NOTE });
      expect((await recipientRow(id, 'b@x.test')).status).toBe('sending');
      expect(await claimBatch(100, false)).toEqual([]);
      expect(await expireStuck()).toBe(0);
    });

    it('skips queued people who unsubscribed or bounced, in sending and paused campaigns only', async () => {
      await addMember('a@x.test');
      await addMember('b@x.test');
      await addMember('c@x.test');
      const done = await startEmail(3);
      await stopCampaign(done);
      // A person left waiting in the done campaign: finishDrained's job, not this one.
      await sql`UPDATE email_campaign_recipients SET status = 'queued' WHERE campaign_id = ${done} AND email = 'b@x.test'`;
      const open = await startEmail(3);

      await sql`UPDATE club_members SET unsubscribed_at = now() WHERE email = 'b@x.test'`;
      expect(await skipRefused()).toBe(1);
      expect((await recipientRow(open, 'b@x.test')).status).toBe('skipped');

      await pauseCampaign(open, PAUSE_NOTE.auth);
      await addBounce('C@x.test ');
      expect(await skipRefused()).toBe(1);
      expect((await recipientRow(open, 'c@x.test')).status).toBe('skipped');

      expect((await recipientRow(open, 'a@x.test')).status).toBe('queued');
      expect((await recipientRow(done, 'b@x.test')).status).toBe('queued');
      expect(await skipRefused()).toBe(0);
    });

    it('pauses a campaign once 3% of at least 100 sent bounced', async () => {
      expect(BOUNCE_GUARD).toEqual({ minSent: 100, percent: 3 });
      await addMembers(120);
      const id = await startEmail(120);
      await setStatus(id, 99, 'sent');
      await bounce(id, 3);
      expect(await pauseIfBouncing()).toBe(false);

      await setStatus(id, 100, 'sent');
      await sql`UPDATE email_campaign_recipients SET bounced_at = NULL WHERE campaign_id = ${id}`;
      await bounce(id, 2);
      expect(await pauseIfBouncing()).toBe(false);
      expect((await campaignRow(id)).status).toBe('sending');

      await bounce(id, 1);
      expect(await pauseIfBouncing()).toBe(true);
      expect(await campaignRow(id)).toMatchObject({ status: 'paused', note: PAUSE_NOTE.bounces });
      expect(await pauseIfBouncing()).toBe(false);
    });

    it('pauses on 6 bounces of 200 sent, not on 5', async () => {
      await addMembers(200);
      const id = await startEmail(200);
      await setStatus(id, 200, 'sent');
      await bounce(id, 5);
      expect(await pauseIfBouncing()).toBe(false);
      await bounce(id, 1);
      expect(await pauseIfBouncing()).toBe(true);
    });

    it('after a resume watches only the sends that came after it', async () => {
      await addMembers(300);
      const id = await startEmail(300);
      // Before the pause: 100 sent an hour ago, 10 of them bounced.
      await sql`
        UPDATE email_campaign_recipients SET status = 'sent', sent_at = now() - interval '1 hour'
        WHERE campaign_id = ${id} AND email IN (
          SELECT email FROM email_campaign_recipients WHERE campaign_id = ${id} ORDER BY email LIMIT 100)`;
      await bounce(id, 10);
      expect(await pauseIfBouncing()).toBe(true);

      expect(await resumeCampaign(id)).toBe(true);
      const resumed = await campaignRow(id);
      expect(resumed.status).toBe('sending');
      expect(resumed.bounce_guard_from).toBeInstanceOf(Date);
      // The next run: no new send yet, so the old bounces do not pause it again.
      expect(await pauseIfBouncing()).toBe(false);
      expect((await campaignRow(id)).status).toBe('sending');

      // 100 new sends after the resume, 2 new bounces: 2%, while all rows would be 12 of 200.
      await sql`
        UPDATE email_campaign_recipients r SET status = 'sent', sent_at = c.bounce_guard_from + interval '1 second'
        FROM email_campaigns c
        WHERE c.id = r.campaign_id AND r.campaign_id = ${id} AND r.email IN (
          SELECT email FROM email_campaign_recipients WHERE campaign_id = ${id} AND status = 'queued'
          ORDER BY email LIMIT 100)`;
      const newBounce = (count: number) => sql`
        UPDATE email_campaign_recipients r SET bounced_at = now()
        FROM email_campaigns c
        WHERE c.id = r.campaign_id AND r.campaign_id = ${id} AND r.email IN (
          SELECT x.email FROM email_campaign_recipients x JOIN email_campaigns y ON y.id = x.campaign_id
          WHERE x.campaign_id = ${id} AND x.bounced_at IS NULL AND x.sent_at > y.bounce_guard_from
          ORDER BY x.email LIMIT ${count}::int)`;
      await newBounce(2);
      expect(await pauseIfBouncing()).toBe(false);
      expect((await campaignRow(id)).status).toBe('sending');

      await newBounce(1);
      expect(await pauseIfBouncing()).toBe(true);
      expect(await campaignRow(id)).toMatchObject({ status: 'paused', note: PAUSE_NOTE.bounces });
    });

    it('stopping cancels the people not yet sent and closes the campaign', async () => {
      await addMember('a@x.test');
      await addMember('b@x.test');
      await addMember('c@x.test');
      const id = await startEmail(3);
      const [claimed] = await claimBatch(1, false);
      await pauseCampaign(id, PAUSE_NOTE.quotaDaily);

      expect(await stopCampaign(id)).toBe(2);
      const campaign = await campaignRow(id);
      expect(campaign).toMatchObject({ status: 'done', note: '' });
      expect(campaign.finished_at).not.toBeNull();
      expect((await recipientRow(id, claimed.email)).status).toBe('sending');
      const [{ n }] = await sql`
        SELECT count(*)::int AS n FROM email_campaign_recipients WHERE campaign_id = ${id} AND status = 'cancelled'`;
      expect(n).toBe(2);

      expect(await stopCampaign(id)).toBeNull();
      expect(await stopCampaign(await addDraft())).toBeNull();
      expect(await stopCampaign(id + 100)).toBeNull();
    });

    it('a campaign with nobody left is done', async () => {
      await addMember('a@x.test');
      await addMember('b@x.test');
      const id = await startEmail(2);
      const claimed = await claimBatch(1, false);
      await finishDrained(false);
      expect((await campaignRow(id)).status).toBe('sending');

      await markSent(claimed, ['re_1']);
      await finishDrained(false);
      expect((await campaignRow(id)).status).toBe('sending');

      await markSent(await claimBatch(1, false), ['re_2']);
      await finishDrained(true);
      expect((await campaignRow(id)).status).toBe('sending');
      await finishDrained(false);
      const campaign = await campaignRow(id);
      expect(campaign.status).toBe('done');
      expect(campaign.finished_at).not.toBeNull();
    });

    it('leaves a paused campaign open even with nobody left', async () => {
      await addMember('a@x.test');
      const id = await startEmail(1);
      await markSent(await claimBatch(1, false), ['re_1']);
      await pauseCampaign(id, PAUSE_NOTE.auth);
      await finishDrained(false);
      expect((await campaignRow(id)).status).toBe('paused');
    });

    it('cancels anyone requeued into a campaign that was stopped meanwhile', async () => {
      await addMember('a@x.test');
      await addMember('b@x.test');
      const stopped = await startEmail(2);
      const [claimed] = await claimBatch(1, false);
      expect(await stopCampaign(stopped)).toBe(1);
      // A requeue that read the campaign as sending just before the stop landed.
      await sql`
        UPDATE email_campaign_recipients SET status = 'queued'
        WHERE campaign_id = ${stopped} AND email = ${claimed.email}`;
      const open = await startEmail(2);

      // Either mode's run cleans up: a done campaign is never sent again.
      await finishDrained(true);
      expect((await recipientRow(stopped, claimed.email)).status).toBe('cancelled');
      expect((await recipientRow(open, 'a@x.test')).status).toBe('queued');
      expect((await campaignRow(open)).status).toBe('sending');
    });

    it('pauses and resumes only an open campaign', async () => {
      await addMember('a@x.test');
      const id = await startEmail(1);
      expect(await pauseCampaign(id, PAUSE_NOTE.quotaMonthly)).toBe(true);
      expect(await pauseCampaign(id, PAUSE_NOTE.auth)).toBe(false);
      expect(await openCampaign()).toEqual({ id, status: 'paused', note: PAUSE_NOTE.quotaMonthly });
      expect(await claimBatch(100, false)).toEqual([]);

      expect(await resumeCampaign(id)).toBe(true);
      expect(await resumeCampaign(id)).toBe(false);
      expect(await openCampaign()).toEqual({ id, status: 'sending', note: '' });
      expect(await claimBatch(100, false)).toHaveLength(1);

      await stopCampaign(id);
      expect(await openCampaign()).toBeNull();
      expect(await resumeCampaign(id)).toBe(false);
    });
  });

  describe('clicks, unsubscribes, button and counts', () => {
    it('records the first click and an unsubscribe on the campaign row only', async () => {
      await addMember('a@x.test');
      const earlier = await startEmail(1);
      await stopCampaign(earlier);
      const id = await startEmail(1);
      await sql`UPDATE email_campaign_recipients SET status = 'sent' WHERE campaign_id = ${id}`;

      await recordClick(id, ' A@x.test ');
      const first = (await recipientRow(id, 'a@x.test')).clicked_at;
      expect(first).not.toBeNull();
      await sql`UPDATE email_campaign_recipients SET clicked_at = clicked_at - interval '1 hour' WHERE campaign_id = ${id}`;
      const hourAgo = (await recipientRow(id, 'a@x.test')).clicked_at;
      await recordClick(id, 'a@x.test');
      expect((await recipientRow(id, 'a@x.test')).clicked_at).toEqual(hourAgo);

      await recordUnsubscribe(id, 'A@X.TEST');
      await sql`UPDATE email_campaign_recipients SET unsubscribed_at = unsubscribed_at - interval '1 hour' WHERE campaign_id = ${id}`;
      const left = (await recipientRow(id, 'a@x.test')).unsubscribed_at;
      expect(left).not.toBeNull();
      await recordUnsubscribe(id, 'a@x.test');
      expect((await recipientRow(id, 'a@x.test')).unsubscribed_at).toEqual(left);

      await recordClick(id, 'nobody@x.test');
      await recordClick(id + 100, 'a@x.test');
      await recordUnsubscribe(id + 100, 'a@x.test');
      expect(await recipientRow(earlier, 'a@x.test')).toMatchObject({ clicked_at: null, unsubscribed_at: null });
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({ clicked_at: hourAgo, unsubscribed_at: left });
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM email_campaign_recipients`;
      expect(n).toBe(2);
    });

    it('gives the stored button link of a started campaign, never of a draft', async () => {
      await addMember('a@x.test');
      const draft = await addDraft({ buttonUrl: 'https://kidcode.org.il/draft' });
      expect(await buttonTarget(draft)).toBeNull();
      const id = await startEmail(1);
      expect(await buttonTarget(id)).toBe(DEFAULT_CONTENT.buttonUrl);
      await stopCampaign(id);
      expect(await buttonTarget(id)).toBe(DEFAULT_CONTENT.buttonUrl);
      expect(await buttonTarget(id + 100)).toBeNull();
    });

    it('counts the results of one campaign', async () => {
      await addMembers(9);
      const id = await startEmail(9);
      await sql`
        UPDATE email_campaign_recipients r SET status = v.status
        FROM (VALUES ('m000@x.test', 'sent'), ('m001@x.test', 'sent'), ('m002@x.test', 'sent'),
                     ('m003@x.test', 'dry_run'), ('m004@x.test', 'failed'), ('m005@x.test', 'unknown'),
                     ('m006@x.test', 'skipped'), ('m007@x.test', 'cancelled')) AS v(email, status)
        WHERE r.campaign_id = ${id} AND r.email = v.email`;
      await sql`UPDATE email_campaign_recipients SET bounced_at = now() WHERE email = 'm000@x.test'`;
      await sql`UPDATE email_campaign_recipients SET clicked_at = now() WHERE email IN ('m001@x.test', 'm002@x.test')`;
      await sql`UPDATE email_campaign_recipients SET unsubscribed_at = now(), complained_at = now() WHERE email = 'm002@x.test'`;
      await sql`UPDATE email_campaign_recipients SET complained_at = now() WHERE email = 'm001@x.test'`;

      expect(await emailResults(id)).toEqual({
        total: 9,
        sent: 3,
        dryRun: 1,
        failed: 1,
        unknown: 1,
        skipped: 1,
        cancelled: 1,
        bounced: 1,
        clicked: 2,
        unsubscribed: 1,
        complained: 2,
        // m002 both unsubscribed and complained: one person.
        removed: 2,
      });
      expect((await emailResults(id + 100)).total).toBe(0);
    });
  });
});
