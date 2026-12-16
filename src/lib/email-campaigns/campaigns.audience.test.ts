import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import { unsubscribeEmailFromClub } from '@/lib/club-unsubscribe';
import { countAudience, countAudiences, startCampaign, stopCampaign, whyNotStarted } from './campaigns';
import { markTested, saveEmailDraft } from './drafts';
import {
  DEFAULT_CONTENT,
  addBounce,
  addDraft,
  addMember,
  addOrder,
  campaignRow,
  recipientRow,
  sql,
  startEmail,
  useEmailDb,
} from './campaigns.test-helpers';

describe('email campaign audience and start', () => {
  useEmailDb();

  async function testedDraft(): Promise<number> {
    const id = await addDraft();
    await markTested(id, 1);
    return id;
  }

  describe('who is in the audience', () => {
    it('counts the club without the unsubscribed and the bounced', async () => {
      await addMember('dana@x.test');
      await addMember('noa@x.test', '', { unsubscribed: true });
      await addMember('lior@x.test');
      await addBounce('lior@x.test');
      expect(await countAudiences()).toEqual({ all: 1, nonBuyers: 1 });
      expect(await countAudience('all')).toBe(1);
    });

    it('counts as buyers only paid, shipped or delivered orders, whatever the case or spaces', async () => {
      await addMember('dana@x.test');
      await addOrder(' Dana@X.test ', 'SHIPPED');
      await addMember('noa@x.test');
      await addOrder('noa@x.test', 'PENDING');
      expect(await countAudiences()).toEqual({ all: 2, nonBuyers: 1 });

      await addMember('lior@x.test');
      await addOrder('LIOR@x.test', 'PAID');
      await addMember('tal@x.test');
      await addOrder('tal@x.test ', 'DELIVERED');
      await addMember('gal@x.test');
      await addOrder('gal@x.test', 'CANCELLED');
      expect(await countAudiences()).toEqual({ all: 5, nonBuyers: 2 });
      expect(await countAudience('non_buyers')).toBe(2);
    });

    it('matches a bounce and a member written with other case or spaces', async () => {
      await addMember(' Dana@X.test ');
      await addMember('noa@x.test');
      await addBounce(' NOA@x.test');
      expect(await countAudiences()).toEqual({ all: 1, nonBuyers: 1 });
    });

    it('gives one recipient for two member rows of one address, stored trimmed and lowercased', async () => {
      await addMember(' Dana@X.test ');
      await addMember('dana@x.test', 'דנה');
      await addMember('noa@x.test');
      await sql`UPDATE club_members SET first_name = NULL WHERE email = 'noa@x.test'`;
      expect(await countAudience('all')).toBe(2);

      const id = await startEmail(2);
      const rows = await sql`SELECT email, first_name FROM email_campaign_recipients WHERE campaign_id = ${id} ORDER BY email`;
      expect(rows).toEqual([
        { email: 'dana@x.test', first_name: 'דנה' },
        { email: 'noa@x.test', first_name: '' },
      ]);
    });

    it('leaves out an address unsubscribed under another written form of it', async () => {
      // An older row stored as typed. The unsubscribe adds a second, normalized row.
      await sql`INSERT INTO club_members (email, first_name) VALUES (' Dana@X.test ', 'דנה')`;
      await addMember('noa@x.test');
      await unsubscribeEmailFromClub(' Dana@X.test ');
      const [legacy] = await sql`SELECT unsubscribed_at FROM club_members WHERE email = ' Dana@X.test '`;
      expect(legacy.unsubscribed_at).toBeNull();

      expect(await countAudiences()).toEqual({ all: 1, nonBuyers: 1 });
      const id = await startEmail(1);
      const queued = await sql`SELECT email FROM email_campaign_recipients WHERE campaign_id = ${id}`;
      expect(queued).toEqual([{ email: 'noa@x.test' }]);
    });
  });

  describe('starting', () => {
    it('starts a dry run of a never-tested draft, and refuses the real start of it', async () => {
      const id = await addDraft();
      await addMember('a@x.test', 'אביב');
      const input = { id, audience: 'all' as const, confirmedCount: 1, revision: 1 };
      expect(await startCampaign({ ...input, dryRun: false })).toBe(false);
      expect(await whyNotStarted({ ...input, dryRun: false })).toEqual({ kind: 'not-tested' });
      expect((await campaignRow(id)).status).toBe('draft');

      expect(await startCampaign({ ...input, dryRun: true })).toBe(true);
      expect(await campaignRow(id)).toMatchObject({ status: 'sending', dry_run: true });
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({ status: 'queued' });
    });

    it('refuses a dry run with a stale revision', async () => {
      const id = await addDraft();
      await addMember('a@x.test');
      const input = { id, audience: 'all' as const, confirmedCount: 1, revision: 2, dryRun: true };
      expect(await startCampaign(input)).toBe(false);
      expect(await whyNotStarted(input)).toEqual({ kind: 'unclear' });
      expect((await campaignRow(id)).status).toBe('draft');
    });

    it('starts only with the count the shop confirmed, the tested revision and nothing else open', async () => {
      const id = await testedDraft();
      await addMember('a@x.test', 'אביב');
      expect(await startCampaign({ id, audience: 'all', confirmedCount: 2, revision: 1, dryRun: false })).toBe(false);
      expect(await whyNotStarted({ id, audience: 'all', confirmedCount: 2, revision: 1, dryRun: false })).toEqual({
        kind: 'count',
        count: 1,
      });
      expect(await recipientRow(id, 'a@x.test')).toBeUndefined();
      expect((await campaignRow(id)).status).toBe('draft');

      expect(await startCampaign({ id, audience: 'all', confirmedCount: 1, revision: 1, dryRun: false })).toBe(true);
      expect(await recipientRow(id, 'a@x.test')).toMatchObject({ status: 'queued', attempts: 0, first_name: 'אביב' });
      const campaign = await campaignRow(id);
      expect(campaign).toMatchObject({ status: 'sending', audience: 'all', dry_run: false, note: '' });
      expect(campaign.started_at).not.toBeNull();
    });

    it('queues only the non-buyers for that audience, and records a dry run', async () => {
      const id = await testedDraft();
      await addMember('dana@x.test');
      await addOrder('dana@x.test', 'PAID');
      await addMember('noa@x.test');
      expect(await startCampaign({ id, audience: 'non_buyers', confirmedCount: 1, revision: 1, dryRun: true })).toBe(
        true,
      );
      const rows = await sql`SELECT email FROM email_campaign_recipients WHERE campaign_id = ${id}`;
      expect(rows).toEqual([{ email: 'noa@x.test' }]);
      expect(await campaignRow(id)).toMatchObject({ audience: 'non_buyers', dry_run: true });
    });

    it('refuses an empty audience', async () => {
      const id = await testedDraft();
      expect(await startCampaign({ id, audience: 'all', confirmedCount: 0, revision: 1, dryRun: false })).toBe(false);
      expect(await whyNotStarted({ id, audience: 'all', confirmedCount: 0, revision: 1, dryRun: false })).toEqual({
        kind: 'count',
        count: 0,
      });
    });

    it('refuses a draft changed after its test send', async () => {
      const id = await testedDraft();
      await addMember('a@x.test');
      const saved = await saveEmailDraft({ id, revision: 1, editor: 'e2', content: { ...DEFAULT_CONTENT, subject: 'אחר' } });
      expect(saved).toEqual({ id, revision: 2 });

      for (const revision of [1, 2]) {
        const input = { id, audience: 'all' as const, confirmedCount: 1, revision, dryRun: false };
        expect(await startCampaign(input)).toBe(false);
        expect(await whyNotStarted(input)).toEqual({ kind: 'not-tested' });
      }
      expect(await recipientRow(id, 'a@x.test')).toBeUndefined();

      await markTested(id, 2);
      expect(await startCampaign({ id, audience: 'all', confirmedCount: 1, revision: 2, dryRun: false })).toBe(true);
    });

    it('refuses a draft that was never tested', async () => {
      const id = await addDraft();
      await addMember('a@x.test');
      const input = { id, audience: 'all' as const, confirmedCount: 1, revision: 1, dryRun: false };
      expect(await startCampaign(input)).toBe(false);
      expect(await whyNotStarted(input)).toEqual({ kind: 'not-tested' });
    });

    it('refuses while another campaign is open', async () => {
      await addMember('a@x.test');
      const first = await startEmail(1);
      const second = await testedDraft();
      const input = { id: second, audience: 'all' as const, confirmedCount: 1, revision: 1, dryRun: false };
      expect(await startCampaign(input)).toBe(false);
      expect(await whyNotStarted(input)).toEqual({ kind: 'other-open' });
      expect(await recipientRow(second, 'a@x.test')).toBeUndefined();

      await sql`UPDATE email_campaigns SET status = 'paused' WHERE id = ${first}`;
      expect(await startCampaign(input)).toBe(false);
      expect(await whyNotStarted(input)).toEqual({ kind: 'other-open' });

      await stopCampaign(first);
      expect(await startCampaign(input)).toBe(true);
    });

    it('refuses a campaign that already started, or does not exist', async () => {
      await addMember('a@x.test');
      const id = await startEmail(1);
      const input = { id, audience: 'all' as const, confirmedCount: 1, revision: 1, dryRun: false };
      expect(await startCampaign(input)).toBe(false);
      expect(await whyNotStarted(input)).toEqual({ kind: 'not-draft' });
      const [{ n }] = await sql`SELECT count(*) AS n FROM email_campaign_recipients`;
      expect(Number(n)).toBe(1);

      const missing = { ...input, id: id + 100 };
      expect(await startCampaign(missing)).toBe(false);
      expect(await whyNotStarted(missing)).toEqual({ kind: 'not-draft' });
    });

    it('answers false when the one-open index refuses a start that raced another', async () => {
      await addMember('a@x.test');
      const first = await testedDraft();
      const second = await testedDraft();
      // What a start running at the same moment as another would meet: its own
      // check saw nothing open, then the index refused the second open campaign.
      // The trigger opens the other draft just before this one opens.
      await sql`
        CREATE FUNCTION open_another() RETURNS trigger AS $$
        BEGIN
          UPDATE email_campaigns SET status = 'paused' WHERE id <> NEW.id AND status = 'draft';
          RETURN NEW;
        END $$ LANGUAGE plpgsql`;
      await sql`
        CREATE TRIGGER open_another BEFORE UPDATE ON email_campaigns
        FOR EACH ROW WHEN (OLD.status = 'draft' AND NEW.status = 'sending') EXECUTE FUNCTION open_another()`;
      try {
        expect(await startCampaign({ id: first, audience: 'all', confirmedCount: 1, revision: 1, dryRun: false })).toBe(
          false,
        );
        expect((await campaignRow(first)).status).toBe('draft');
        expect((await campaignRow(second)).status).toBe('draft');
        expect(await recipientRow(first, 'a@x.test')).toBeUndefined();
      } finally {
        await sql`DROP TRIGGER open_another ON email_campaigns`;
        await sql`DROP FUNCTION open_another()`;
      }
    });

    it('passes on any other database error', async () => {
      await addMember('a@x.test');
      const id = await testedDraft();
      // The audience CHECK refuses the value: check_violation.
      await expect(
        startCampaign({ id, audience: 'everyone' as 'all', confirmedCount: 1, revision: 1, dryRun: false }),
      ).rejects.toMatchObject({ code: '23514' });
    });
  });
});
