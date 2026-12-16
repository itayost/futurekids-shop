import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import { unsubscribeEmailFromClub } from '@/lib/club-unsubscribe';
import { handleInboundMessage } from '@/lib/whatsapp/inbound';
import { postgresInboundDeps } from '@/lib/whatsapp/opt-out-store';
import type { WebhookConfig } from '@/lib/whatsapp/config';
import { saveSubscriber } from './subscribers';
import { claimBatch, countAudiences, startCampaign } from '@/lib/email-campaigns/campaigns';
import { markTested } from '@/lib/email-campaigns/drafts';

const DANA = { phone: '+972501234567', firstName: 'דנה', email: 'dana@example.test' };
const RON = { phone: '+972502222222', firstName: 'רון', email: 'ron@example.test' };

const config = { phoneNumberId: 'own-id', dryRun: true } as unknown as WebhookConfig;
const client = { sendText: vi.fn() };

describe('one refusal covers email and WhatsApp', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v);

  const addSequence = (phone: string, email: string, status = 'active', token = phone + email) =>
    sql`INSERT INTO wa_cart_sequences (order_id, phone, email, items, restore_token, consent_text, status)
        VALUES (${'o-' + token}, ${phone}, ${email}, ${'[]'}::jsonb, ${token}, ${'consent'}, ${status})`;

  it('an email unsubscribe opts out the number that joined with that email', async () => {
    await saveSubscriber(DANA);
    await unsubscribeEmailFromClub('Dana@Example.test');
    expect(await sql`SELECT phone, reason FROM wa_opt_outs`).toEqual([
      { phone: DANA.phone, reason: 'email-unsubscribe' },
    ]);
  });

  it('a number known from both a cart and the popup is opted out once, and its reminder stops', async () => {
    await saveSubscriber(DANA);
    await addSequence(DANA.phone, DANA.email);
    await unsubscribeEmailFromClub(DANA.email);
    expect(await sql`SELECT phone FROM wa_opt_outs`).toEqual([{ phone: DANA.phone }]);
    expect(await sql`SELECT status FROM wa_cart_sequences`).toEqual([{ status: 'opted_out' }]);
  });

  it('stops the reminder of a listed number even when the cart was ordered with another email', async () => {
    await saveSubscriber(DANA);
    await addSequence(DANA.phone, 'other@example.test');
    await unsubscribeEmailFromClub(DANA.email);
    expect(await sql`SELECT status FROM wa_cart_sequences`).toEqual([{ status: 'opted_out' }]);
  });

  it('a WhatsApp opt-out finds the email from the popup', async () => {
    await saveSubscriber(DANA);
    expect(await postgresInboundDeps(config, client).emailsForPhone(DANA.phone)).toEqual([
      'dana@example.test',
    ]);
  });

  it('a number known from both tables with two different emails returns both, each once', async () => {
    await saveSubscriber(DANA);
    await addSequence(DANA.phone, 'Cart@Example.test');
    await addSequence(DANA.phone, 'dana@example.test', 'done', 'second');
    const emails = await postgresInboundDeps(config, client).emailsForPhone(DANA.phone);
    expect([...emails].sort()).toEqual(['cart@example.test', 'dana@example.test']);
  });

  it('leaves other members alone', async () => {
    await saveSubscriber(DANA);
    await saveSubscriber(RON);
    await addSequence(RON.phone, RON.email);
    await unsubscribeEmailFromClub(DANA.email);
    expect(await sql`SELECT phone FROM wa_opt_outs`).toEqual([{ phone: DANA.phone }]);
    expect(await sql`SELECT status FROM wa_cart_sequences`).toEqual([{ status: 'active' }]);
  });

  it('an email in neither table changes nothing in wa_opt_outs', async () => {
    await saveSubscriber(DANA);
    await unsubscribeEmailFromClub('nobody@example.test');
    expect(await sql`SELECT * FROM wa_opt_outs`).toEqual([]);
    expect(await sql`SELECT email FROM club_members WHERE unsubscribed_at IS NOT NULL`).toEqual([
      { email: 'nobody@example.test' },
    ]);
  });

  it('keeps the old behaviour for a number only in wa_cart_sequences, matching the email in any letter case', async () => {
    await addSequence(RON.phone, 'Ron@Example.TEST');
    await unsubscribeEmailFromClub('ron@example.test');
    expect(await sql`SELECT phone, reason FROM wa_opt_outs`).toEqual([
      { phone: RON.phone, reason: 'email-unsubscribe' },
    ]);
    expect(await sql`SELECT status FROM wa_cart_sequences`).toEqual([{ status: 'opted_out' }]);
  });

  it('matches a subscriber stored with a mixed-case email', async () => {
    await saveSubscriber(DANA);
    await sql`UPDATE wa_subscriber_emails SET email = ${'Dana@EXAMPLE.test'}`;
    await unsubscribeEmailFromClub('dana@example.test');
    expect(await sql`SELECT phone FROM wa_opt_outs`).toEqual([{ phone: DANA.phone }]);
  });

  describe('a number that joined with one email and later with another', () => {
    const NEW_EMAIL = 'dana.new@example.test';
    beforeEach(async () => {
      await saveSubscriber(DANA);
      await saveSubscriber({ ...DANA, email: NEW_EMAIL });
    });

    it('"הסר" unsubscribes both emails', async () => {
      vi.spyOn(console, 'info').mockImplementation(() => {});
      // wa_inbound_messages is not a table of this database; the rest is the real path.
      const deps = { ...postgresInboundDeps(config, client), recordInbound: async () => true };
      const message = { wamid: 'w1', from: '972501234567', phoneNumberId: 'own-id', text: 'הסר', messageType: 'text' };
      expect(await handleInboundMessage(message, deps)).toBe('opted-out');
      expect(await sql`SELECT email FROM club_members WHERE unsubscribed_at IS NOT NULL ORDER BY email`).toEqual([
        { email: NEW_EMAIL },
        { email: DANA.email },
      ]);
    });

    it.each([
      ['old', DANA.email],
      ['new', NEW_EMAIL],
    ])('an unsubscribe by the %s email opts the number out and stops its reminder', async (_which, email) => {
      await addSequence(DANA.phone, 'other@example.test');
      await unsubscribeEmailFromClub(email);
      expect(await sql`SELECT phone, reason FROM wa_opt_outs`).toEqual([
        { phone: DANA.phone, reason: 'email-unsubscribe' },
      ]);
      expect(await sql`SELECT status FROM wa_cart_sequences`).toEqual([{ status: 'opted_out' }]);
    });
  });
  describe('campaign email', () => {
    const addClubMember = (email: string) => sql`INSERT INTO club_members (email) VALUES (${email})`;

    /** A tested draft started for everyone currently in the audience. */
    async function startForAll(): Promise<number> {
      const rows = await sql`
        INSERT INTO email_campaigns (name, subject, preheader, headline, body, button_label, button_url, status)
        VALUES ('n', 's', 'p', 'h', 'b', 'l', ${'https://kidcode.org.il/shop'}, 'draft')
        RETURNING id`;
      const id = Number(rows[0].id);
      await markTested(id, 1);
      const { all } = await countAudiences();
      const started = await startCampaign({ id, audience: 'all', confirmedCount: all, revision: 1, dryRun: false });
      expect(started).toBe(true);
      return id;
    }

    it('a WhatsApp "הסר" for a number joined with an email removes that member from the audience', async () => {
      vi.spyOn(console, 'info').mockImplementation(() => {});
      await saveSubscriber(DANA);
      await saveSubscriber(RON);
      await addClubMember(DANA.email);
      await addClubMember(RON.email);
      expect((await countAudiences()).all).toBe(2);

      const deps = { ...postgresInboundDeps(config, client), recordInbound: async () => true };
      const message = { wamid: 'w2', from: '972501234567', phoneNumberId: 'own-id', text: 'הסר', messageType: 'text' };
      expect(await handleInboundMessage(message, deps)).toBe('opted-out');

      expect((await countAudiences()).all).toBe(1);
      expect(await sql`SELECT email FROM club_members WHERE unsubscribed_at IS NULL`).toEqual([{ email: RON.email }]);
    });

    it('an email unsubscribe skips that member\'s queued campaign row at the next claim', async () => {
      await addClubMember(DANA.email);
      await addClubMember(RON.email);
      await startForAll();

      await unsubscribeEmailFromClub(' Dana@Example.test ');

      const claimed = await claimBatch(10, false);
      expect(claimed.map((c) => c.email)).toEqual([RON.email]);
    });
  });
});
