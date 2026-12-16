import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import { unsubscribeEmailFromClub } from '@/lib/club-unsubscribe';
import * as campaigns from './campaigns';
import {
  claimBatch,
  markFailed,
  markSent,
  markTrial,
  markUnknown,
  requeue,
  skipRefused,
  stopCampaign,
} from './campaigns';
import {
  DEFAULT_CONTENT,
  addBounce,
  addMember,
  addMembers,
  recipientRow,
  sql,
  startEmail,
  useEmailDb,
} from './campaigns.test-helpers';
import { drainEmailCampaigns, type EmailDrainDeps } from './drain';
import type { BatchResult } from './resend-batch';

// Outside quiet hours.
const TUESDAY_NOON = new Date('2026-12-08T12:00:00+02:00');

describe('email campaign claims and results', () => {
  useEmailDb();

  describe('claims', () => {
    it('two runs at once never claim the same person', async () => {
      await addMembers(150);
      const id = await startEmail(150);
      const [first, second] = await Promise.all([claimBatch(100, false), claimBatch(100, false)]);
      const emails = [...first, ...second].map((r) => r.email);
      expect(emails).toHaveLength(150);
      expect(new Set(emails).size).toBe(150);
      expect([first.length, second.length].sort((a, b) => a - b)).toEqual([50, 100]);
      const [counts] = await sql`
        SELECT (count(*) FILTER (WHERE status = 'sending' AND attempts = 1 AND claimed_at IS NOT NULL))::int AS claimed,
               count(*)::int AS total
        FROM email_campaign_recipients WHERE campaign_id = ${id}`;
      expect(counts).toEqual({ claimed: 150, total: 150 });
      expect(await claimBatch(100, false)).toEqual([]);
    });

    it('hands out the campaign content and the first name with every person, by address order', async () => {
      await addMember('b@x.test', 'בר');
      await addMember('a@x.test', 'אביב');
      await addMember('c@x.test');
      const id = await startEmail(3);
      const claimed = await claimBatch(2, false);
      expect([...claimed].sort((x, y) => x.email.localeCompare(y.email))).toEqual([
        { campaignId: id, email: 'a@x.test', attempts: 1, firstName: 'אביב', content: DEFAULT_CONTENT },
        { campaignId: id, email: 'b@x.test', attempts: 1, firstName: 'בר', content: DEFAULT_CONTENT },
      ]);
      expect((await recipientRow(id, 'c@x.test')).status).toBe('queued');
    });

    it('skips at claim time anyone who unsubscribed or bounced since the start', async () => {
      await addMember('a@x.test');
      await addMember('b@x.test');
      await addMember('c@x.test');
      await addMember('d@x.test');
      const id = await startEmail(4);
      await sql`UPDATE club_members SET unsubscribed_at = now() WHERE email = 'a@x.test'`;
      await addBounce(' B@X.test ');
      await sql`DELETE FROM club_members WHERE email = 'd@x.test'`;

      const claimed = await claimBatch(100, false);
      expect(claimed.map((r) => r.email)).toEqual(['c@x.test']);
      expect((await recipientRow(id, 'a@x.test')).status).toBe('queued');
      expect((await recipientRow(id, 'b@x.test')).status).toBe('queued');
      expect(await claimBatch(100, false)).toEqual([]);
    });

    it('refuses and skips a person who unsubscribed under another written form after the start', async () => {
      // An older row stored as typed; the unsubscribe adds a normalized row and leaves it subscribed.
      await sql`INSERT INTO club_members (email) VALUES (' Dana@X.test ')`;
      await addMember('noa@x.test');
      const id = await startEmail(2);
      await unsubscribeEmailFromClub('dana@x.test');

      expect((await claimBatch(100, false)).map((r) => r.email)).toEqual(['noa@x.test']);
      expect((await recipientRow(id, 'dana@x.test')).status).toBe('queued');
      expect(await skipRefused()).toBe(1);
      expect((await recipientRow(id, 'dana@x.test')).status).toBe('skipped');
    });

    it('claims only from a sending campaign of the same mode', async () => {
      await addMember('a@x.test');
      const id = await startEmail(1, { dryRun: true });
      expect(await claimBatch(100, false)).toEqual([]);

      await sql`UPDATE email_campaigns SET status = 'paused' WHERE id = ${id}`;
      expect(await claimBatch(100, true)).toEqual([]);

      await sql`UPDATE email_campaigns SET status = 'sending' WHERE id = ${id}`;
      expect((await claimBatch(100, true)).map((r) => r.email)).toEqual(['a@x.test']);
    });
  });

  describe('results', () => {
    it('marks everyone sent with their own Resend id, paired by position', async () => {
      await addMember('a@x.test');
      await addMember('b@x.test');
      await addMember('c@x.test');
      const id = await startEmail(3);
      const claimed = await claimBatch(100, false);
      const ids = claimed.map((r) => `re_${r.email}`);
      await markSent([...claimed].reverse(), [...ids].reverse());
      for (const email of ['a@x.test', 'b@x.test', 'c@x.test']) {
        const row = await recipientRow(id, email);
        expect(row).toMatchObject({ status: 'sent', resend_id: `re_${email}`, last_error: '' });
        expect(row.sent_at).not.toBeNull();
      }
    });

    it('refuses to pair rows and ids of different lengths', async () => {
      await addMember('a@x.test');
      const id = await startEmail(1);
      const claimed = await claimBatch(100, false);
      await expect(markSent(claimed, [])).rejects.toThrow();
      expect((await recipientRow(id, 'a@x.test')).status).toBe('sending');
    });

    it('a result changes only the row of the claim that made it', async () => {
      await addMember('a@x.test');
      const id = await startEmail(1);
      const [run1] = await claimBatch(100, false);
      await requeue([run1], 'timeout');
      const [run2] = await claimBatch(100, false);
      expect(run2.attempts).toBe(2);

      await markSent([run1], ['re_old']);
      await markTrial([run1]);
      await markFailed(run1, 'late');
      await markUnknown([run1], 'late');
      await requeue([run1], 'late');
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({
        status: 'sending',
        attempts: 2,
        resend_id: null,
        last_error: 'timeout',
      });

      await markSent([run2], ['re_a']);
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({ status: 'sent', resend_id: 're_a', last_error: '' });
      await markFailed(run2, 'after');
      await markUnknown([run2], 'after');
      await requeue([run2], 'after');
      expect((await recipientRow(id, 'a@x.test')).status).toBe('sent');
    });

    it('a person marked unknown is marked sent when Resend confirmed the claim', async () => {
      await addMember('a@x.test');
      const id = await startEmail(1);
      const [run] = await claimBatch(100, false);
      await markUnknown([run], 'no answer');
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({ status: 'unknown', last_error: 'no answer' });
      await markSent([{ ...run, attempts: run.attempts + 1 }], ['re_other']);
      expect((await recipientRow(id, 'a@x.test')).status).toBe('unknown');
      await markSent([run], ['re_a']);
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({ status: 'sent', resend_id: 're_a', last_error: '' });
    });

    it('marks a dry run, a failure and an unknown with their notes, without a sent time', async () => {
      await addMember('a@x.test');
      await addMember('b@x.test');
      await addMember('c@x.test');
      const id = await startEmail(3);
      const [a, b, c] = [...(await claimBatch(100, false))].sort((x, y) => x.email.localeCompare(y.email));
      await markTrial([a]);
      await markFailed(b, 'invalid address');
      await markUnknown([c], 'no answer');
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({ status: 'dry_run', sent_at: null });
      expect(await recipientRow(id, 'b@x.test')).toMatchObject({ status: 'failed', last_error: 'invalid address' });
      expect(await recipientRow(id, 'c@x.test')).toMatchObject({ status: 'unknown', last_error: 'no answer' });
    });

    it('a person requeued four times is still queued, and is sent at the next healthy run', async () => {
      await addMember('a@x.test');
      const id = await startEmail(1);
      for (let attempt = 1; attempt <= 4; attempt++) {
        const [run] = await claimBatch(100, false);
        expect(run.attempts).toBe(attempt);
        await requeue([run], `busy ${attempt}`);
        expect(await recipientRow(id, 'a@x.test')).toMatchObject({ status: 'queued', last_error: `busy ${attempt}` });
      }

      // The links are signed; without a secret the unsubscribe builder only complains.
      vi.stubEnv('UNSUBSCRIBE_SECRET', 'test-unsubscribe-secret');
      const send = vi.fn<EmailDrainDeps['send']>(async (emails) => ({ kind: 'sent', ids: emails.map((_, i) => `re_${i}`) }));
      const summary = await drainEmailCampaigns({
        store: campaigns,
        send,
        dryRun: false,
        batchSize: 100,
        senderReady: true,
        now: () => TUESDAY_NOON,
        logger: { info: () => {}, warn: () => {}, error: () => {} },
      });

      expect(summary).toMatchObject({ sent: 1, failed: 0, stopped: null });
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0].map((e) => e.to)).toEqual(['a@x.test']);
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({ status: 'sent', attempts: 5, resend_id: 're_0', last_error: '' });
      vi.unstubAllEnvs();
    });

    it('a single left unknown after a refused retry is never claimed or emailed again', async () => {
      for (const email of ['a@x.test', 'b@x.test', 'c@x.test']) await addMember(email);
      const id = await startEmail(3);
      vi.stubEnv('UNSUBSCRIBE_SECRET', 'test-unsubscribe-secret');
      // The batch is refused, a's single times out (it may have gone out), and the retry with
      // the same key is answered with a rate limit. After that, Resend is healthy.
      const answers: BatchResult[] = [
        { kind: 'invalid', message: 'bad batch' },
        { kind: 'unknown', message: 'timeout' },
        { kind: 'rate-limited' },
      ];
      const send = vi.fn<EmailDrainDeps['send']>(
        async (emails) => answers.shift() ?? { kind: 'sent', ids: emails.map((e) => `re_${e.to}`) },
      );
      const run = () =>
        drainEmailCampaigns({
          store: campaigns,
          send,
          dryRun: false,
          batchSize: 100,
          senderReady: true,
          now: () => TUESDAY_NOON,
          logger: { info: () => {}, warn: () => {}, error: () => {} },
        });

      expect(await run()).toMatchObject({ unknown: 1, stopped: 'unknown' });
      expect((await recipientRow(id, 'a@x.test')).status).toBe('unknown');
      expect((await recipientRow(id, 'b@x.test')).status).toBe('queued');
      expect((await recipientRow(id, 'c@x.test')).status).toBe('queued');

      expect(await run()).toMatchObject({ sent: 2, unknown: 0, stopped: null });
      expect(await run()).toMatchObject({ sent: 0, unknown: 0, stopped: null });

      expect(send).toHaveBeenCalledTimes(4);
      expect(send.mock.calls[3][0].map((e) => e.to)).toEqual(['b@x.test', 'c@x.test']);
      expect((await recipientRow(id, 'a@x.test')).status).toBe('unknown');
      expect((await recipientRow(id, 'b@x.test')).status).toBe('sent');
      expect((await recipientRow(id, 'c@x.test')).status).toBe('sent');
      vi.unstubAllEnvs();
    });

    it('a person requeued after the campaign was stopped is cancelled', async () => {
      await addMember('a@x.test');
      await addMember('b@x.test');
      const id = await startEmail(2);
      const [run] = await claimBatch(1, false);
      expect(await stopCampaign(id)).toBe(1);
      await requeue([run], 'busy');
      expect((await recipientRow(id, run.email)).status).toBe('cancelled');
    });
  });
});
