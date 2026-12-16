import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import { handleResendEvent } from './events';
import { addDraft, addMember, recipientRow, sql, useEmailDb } from './campaigns.test-helpers';

async function addRecipient(campaignId: number, email: string, resendId: string | null) {
  await sql`
    INSERT INTO email_campaign_recipients (campaign_id, email, status, resend_id)
    VALUES (${campaignId}, ${email}, 'sent', ${resendId})`;
}

const bounce = (over: Record<string, unknown> = {}, bounceType = 'Permanent') => ({
  type: 'email.bounced',
  data: { email_id: 'rid-1', to: ['Dana@X.test'], bounce: { type: bounceType }, tags: { campaign: '1' }, ...over },
});

describe('handleResendEvent', () => {
  useEmailDb();

  it('stores a permanent bounce by its lowercased address and marks the campaign row', async () => {
    const id = await addDraft();
    await addRecipient(id, 'dana@x.test', 'rid-1');

    expect(await handleResendEvent(bounce({ tags: { campaign: String(id) } }))).toBe('bounce');

    const rows = await sql`SELECT email, source FROM email_bounces`;
    expect(rows).toEqual([{ email: 'dana@x.test', source: 'resend-webhook' }]);
    expect((await recipientRow(id, 'dana@x.test')).bounced_at).not.toBeNull();
  });

  it('reads a recipient with a display name as the bare address and marks the row by campaign tag and address', async () => {
    const id = await addDraft();
    await addRecipient(id, 'dana@x.test', 'rid-1');
    await handleResendEvent(bounce({ email_id: 'not-stored', to: ['Dana <Dana@X.test>'], tags: { campaign: String(id) } }));
    expect(await sql`SELECT email FROM email_bounces`).toEqual([{ email: 'dana@x.test' }]);
    expect((await recipientRow(id, 'dana@x.test')).bounced_at).not.toBeNull();
  });

  it('marks the row by campaign tag and address when the Resend id is not stored yet', async () => {
    const id = await addDraft();
    await addRecipient(id, 'dana@x.test', null);

    await handleResendEvent(bounce({ email_id: 'not-stored', tags: { campaign: String(id) } }));

    expect((await recipientRow(id, 'dana@x.test')).bounced_at).not.toBeNull();
  });

  it('stores a permanent bounce of an email with no campaign tag and no recipient row', async () => {
    const event = { type: 'email.bounced', data: { email_id: 'welcome-1', to: ['Noa@X.test'], bounce: { type: 'permanent' } } };

    expect(await handleResendEvent(event)).toBe('bounce');

    expect(await sql`SELECT email FROM email_bounces`).toEqual([{ email: 'noa@x.test' }]);
  });

  it('keeps the first bounced_at and survives a repeat', async () => {
    const id = await addDraft();
    await addRecipient(id, 'dana@x.test', 'rid-1');
    await handleResendEvent(bounce());
    const first = (await recipientRow(id, 'dana@x.test')).bounced_at;
    await handleResendEvent(bounce());
    expect((await recipientRow(id, 'dana@x.test')).bounced_at).toEqual(first);
    expect(await sql`SELECT 1 FROM email_bounces`).toHaveLength(1);
  });

  it('ignores a temporary bounce', async () => {
    const id = await addDraft();
    await addRecipient(id, 'dana@x.test', 'rid-1');

    expect(await handleResendEvent(bounce({}, 'Temporary'))).toBe('ignored');

    expect(await sql`SELECT 1 FROM email_bounces`).toHaveLength(0);
    expect((await recipientRow(id, 'dana@x.test')).bounced_at).toBeNull();
  });

  it('treats a spam complaint as an unsubscribe, which also stops WhatsApp', async () => {
    const id = await addDraft();
    await addMember('dana@x.test');
    await addRecipient(id, 'dana@x.test', 'rid-2');
    await sql`INSERT INTO wa_subscribers (phone, email, consent_text) VALUES ('+972501111111', 'dana@x.test', 'ok')`;
    await sql`INSERT INTO wa_subscriber_emails (phone, email) VALUES ('+972501111111', 'dana@x.test')`;

    const event = { type: 'email.complained', data: { email_id: 'rid-2', to: [' Dana@X.test '], tags: { campaign: String(id) } } };
    expect(await handleResendEvent(event)).toBe('complaint');

    const member = await sql`SELECT unsubscribed_at FROM club_members WHERE email = 'dana@x.test'`;
    expect(member[0].unsubscribed_at).not.toBeNull();
    expect(await sql`SELECT phone FROM wa_opt_outs`).toEqual([{ phone: '+972501111111' }]);
    expect((await recipientRow(id, 'dana@x.test')).complained_at).not.toBeNull();
  });

  it('ignores a bare address without @: never stored as a bounce, never used to mark a row', async () => {
    const id = await addDraft();
    await addRecipient(id, 'foo', null);
    await addRecipient(id, '', null);
    for (const to of ['Name <>', 'Name <foo>']) {
      expect(await handleResendEvent(bounce({ email_id: 'not-stored', to: [to], tags: { campaign: String(id) } }))).toBe('ignored');
      const complaint = { type: 'email.complained', data: { email_id: 'not-stored', to: [to], tags: { campaign: String(id) } } };
      expect(await handleResendEvent(complaint)).toBe('ignored');
    }
    expect(await sql`SELECT 1 FROM email_bounces`).toHaveLength(0);
    expect(await recipientRow(id, 'foo')).toMatchObject({ bounced_at: null, complained_at: null });
    expect(await recipientRow(id, '')).toMatchObject({ bounced_at: null, complained_at: null });
  });

  it('keeps the real addresses of an event that also carries one without @', async () => {
    const id = await addDraft();
    await addRecipient(id, 'foo', null);
    await addRecipient(id, 'dana@x.test', null);
    await handleResendEvent(bounce({ email_id: 'not-stored', to: ['Name <foo>', 'Dana <Dana@X.test>'], tags: { campaign: String(id) } }));
    expect(await sql`SELECT email FROM email_bounces`).toEqual([{ email: 'dana@x.test' }]);
    expect((await recipientRow(id, 'dana@x.test')).bounced_at).not.toBeNull();
    expect((await recipientRow(id, 'foo')).bounced_at).toBeNull();
  });

  it('ignores other event types and malformed payloads', async () => {
    for (const event of [
      null,
      'x',
      {},
      { type: 'email.delivered', data: { to: ['a@x.test'] } },
      { type: 'email.bounced' },
      { type: 'email.bounced', data: { to: 'a@x.test', bounce: { type: 'Permanent' } } },
      { type: 'email.bounced', data: { to: [], bounce: { type: 'Permanent' } } },
      { type: 'email.bounced', data: { to: ['a@x.test'] } },
      { type: 'email.complained', data: { to: [42] } },
    ]) {
      expect(await handleResendEvent(event)).toBe('ignored');
    }
    expect(await sql`SELECT 1 FROM email_bounces`).toHaveLength(0);
  });
});
