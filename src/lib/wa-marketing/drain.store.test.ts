import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import { WhatsAppSendError } from '@/lib/whatsapp/graph';
import * as store from './campaigns';
import { recordWhatsappBlock } from '@/lib/whatsapp/opt-out-store';
import { drainCampaigns } from './drain';
import { A, B, C, addMessage, addPeople, optOut, row, sql, start, statusOf, useCampaignDb } from './campaigns.test-helpers';

describe('drainCampaigns against the real store', () => {
  useCampaignDb();

  it('one unreachable, one opted out before the run, one sent: done with the right counts, and a second run sends nothing', async () => {
    const m = await addMessage('wa_sale');
    await addPeople(A, B, C);
    const campaign = await start(m, 3);
    await optOut(B);

    const sendTemplate = vi.fn(async (input: { to: string }) => {
      if (input.to === A) throw new WhatsAppSendError('not reachable', 131026);
      return 'wamid.OK';
    });
    const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const deps = {
      store,
      whatsapp: { sendTemplate },
      recordBlock: recordWhatsappBlock,
      dryRun: false,
      sendsPerMinute: 30,
      dailyCap: 200,
      now: () => new Date('2026-12-08T12:00:00+02:00'),
      logger: quiet,
    };

    const first = await drainCampaigns(deps);

    expect(first).toEqual({ held: null, stopped: null, sent: 1, trial: 0, failed: 1, unknown: 0 });
    expect(await statusOf(campaign, A)).toBe('failed');
    expect(await statusOf(campaign, B)).toBe('skipped');
    expect(await statusOf(campaign, C)).toBe('sent');
    expect((await row(campaign, C)).whatsapp_message_id).toBe('wamid.OK');
    const [listed] = await store.listCampaigns();
    expect(listed.status).toBe('done');
    expect(listed.counts).toMatchObject({ sent: 1, failed: 1, skipped: 1, waiting: 0 });
    expect(sendTemplate).toHaveBeenCalledTimes(2);
    expect(sendTemplate).not.toHaveBeenCalledWith(expect.objectContaining({ to: B }));

    const second = await drainCampaigns(deps);

    expect(second).toMatchObject({ sent: 0, failed: 0, stopped: null });
    expect(sendTemplate).toHaveBeenCalledTimes(2);
  });

  it('131050 puts the person on the do-not-message list, out of the next audience, and a second call changes nothing', async () => {
    const m = await addMessage('wa_sale');
    await addPeople(A, B);
    const campaign = await start(m, 2);
    const sendTemplate = vi.fn(async (input: { to: string }) => {
      if (input.to === A) throw new WhatsAppSendError('blocked marketing', 131050);
      return 'wamid.OK';
    });
    const deps = {
      store,
      whatsapp: { sendTemplate },
      recordBlock: recordWhatsappBlock,
      dryRun: false,
      sendsPerMinute: 30,
      dailyCap: 200,
      now: () => new Date('2026-12-08T12:00:00+02:00'),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    };

    await drainCampaigns(deps);

    expect(await statusOf(campaign, A)).toBe('failed');
    const [optedOut] = await sql`SELECT reason, opted_out_at FROM wa_opt_outs WHERE phone = ${A}`;
    expect(optedOut.reason).toBe('whatsapp-settings');
    await addPeople(C);
    expect(await store.countAudience(m)).toBe(1);

    await recordWhatsappBlock(A);

    const rows = await sql`SELECT reason, opted_out_at FROM wa_opt_outs WHERE phone = ${A}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(optedOut);
  });
});
