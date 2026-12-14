import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import { WhatsAppSendError } from '@/lib/whatsapp/graph';
import * as store from './campaigns';
import { drainCampaigns } from './drain';
import { A, B, C, addMessage, addPeople, optOut, row, start, statusOf, useCampaignDb } from './campaigns.test-helpers';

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
    const recordBlock = vi.fn().mockResolvedValue(undefined);
    const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const deps = {
      store,
      whatsapp: { sendTemplate },
      recordBlock,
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
});
