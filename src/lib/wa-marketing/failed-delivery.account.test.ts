import { beforeEach, describe, expect, it, vi } from 'vitest';

const fault = vi.hoisted(() => ({ failOnce: null as string | null }));

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return {
    sql: (s: TemplateStringsArray, ...v: unknown[]) => {
      if (fault.failOnce !== null && s.join('?').includes(fault.failOnce)) {
        fault.failOnce = null;
        return Promise.reject(new Error('db down'));
      }
      return helpers.sql(s, ...v);
    },
  };
});

import * as store from './campaigns';
import { drainCampaigns } from './drain';
import { handleFailedDelivery } from './failed-delivery';
import { pauseNote } from './failures';
import {
  A,
  B,
  C,
  D,
  addMessage,
  addPeople,
  optOut,
  row,
  sendToAll,
  sql,
  start,
  statusOf,
  useCampaignDb,
} from './campaigns.test-helpers';

const OWN = 'own-id';
const PAYMENT = 131042;
const LOCKED_ACCOUNT = 131031;

const reportId = (wamid: string, code: number | null = PAYMENT) =>
  handleFailedDelivery({ wamid, phoneNumberId: OWN, code }, OWN);
const report = (phone: string, code: number | null = PAYMENT) => reportId('wamid.' + phone, code);

const campaignOf = async (id: number) =>
  (await sql`SELECT status, note, finished_at FROM campaigns WHERE id = ${id}`)[0];
const countsOf = async (id: number) => (await store.listCampaigns()).find((c) => c.id === id)!.counts;

/** Claims everyone who is left, as the sending loop does, without sending. */
async function claimAll(): Promise<string[]> {
  const phones: string[] = [];
  for (let person = await store.claimNext(false); person; person = await store.claimNext(false)) {
    phones.push(person.phone);
  }
  return phones;
}

/** One run of the real sending loop. Meta accepts everyone and gives new message ids. */
async function drain(onSend: (to: string) => Promise<void> = async () => {}) {
  const sent: string[] = [];
  const summary = await drainCampaigns({
    store,
    whatsapp: {
      sendTemplate: async ({ to }) => {
        await onSend(to);
        sent.push(to);
        return 'wamid.again.' + to;
      },
    },
    recordBlock: async () => {},
    dryRun: false,
    sendsPerMinute: 30,
    dailyCap: 200,
    now: () => new Date('2026-12-08T12:00:00+02:00'),
    logger: { info: () => {}, warn: () => {}, error: () => {} },
  });
  return { sent, summary };
}

describe('a payment or account problem Meta reports after it accepted the message', () => {
  useCampaignDb();
  beforeEach(() => {
    fault.failOnce = null;
    vi.restoreAllMocks();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('a finished campaign opens again, paused, with everyone waiting and nobody failed', async () => {
    const { id } = await sendToAll('wa_1', [A, B, C]);
    await store.finishDrained(false);
    expect((await campaignOf(id)).status).toBe('done');

    for (const phone of [A, B, C]) await report(phone);

    expect(await campaignOf(id)).toEqual({ status: 'paused', note: pauseNote(PAYMENT), finished_at: null });
    expect(await countsOf(id)).toEqual({ waiting: 3, sent: 0, trial: 0, failed: 0, unknown: 0, skipped: 0, cancelled: 0 });
    expect(await store.claimNext(false)).toBeNull();

    expect(await store.resumeCampaign(id)).toBe(true);
    expect((await claimAll()).sort()).toEqual([A, B, C]);
    expect(await claimAll()).toEqual([]);
  });

  it('one the owner ended early stays ended, and the person counts as not reached', async () => {
    const { id } = await sendToAll('wa_1', [A, B]);
    await sql`UPDATE campaign_recipients SET status = 'queued', whatsapp_message_id = NULL WHERE phone = ${B}`;
    await store.pauseCampaign(id, 'stopped');
    expect(await store.finishCampaign(id)).toBe(true);

    await report(A);
    expect((await campaignOf(id)).status).toBe('done');
    expect(await countsOf(id)).toMatchObject({ waiting: 0, failed: 1, cancelled: 1 });
  });

  it('reports that arrive together put everyone back', async () => {
    const { id } = await sendToAll('wa_1', [A, B, C]);
    await store.finishDrained(false);
    await Promise.all([A, B, C, A].map((phone) => report(phone)));
    expect((await campaignOf(id)).status).toBe('paused');
    expect(await countsOf(id)).toMatchObject({ waiting: 3, failed: 0 });
    expect(console.info).toHaveBeenCalledTimes(3);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it('after resume each person is sent to once more, and the campaign finishes again', async () => {
    const { id } = await sendToAll('wa_1', [A, B, C]);
    await store.finishDrained(false);
    for (const phone of [A, B, C]) await report(phone);
    expect((await drain()).sent).toEqual([]);

    await store.resumeCampaign(id);
    expect((await drain()).sent.sort()).toEqual([A, B, C]);
    expect((await drain()).sent).toEqual([]);
    const campaign = await campaignOf(id);
    expect(campaign.status).toBe('done');
    expect(campaign.finished_at).not.toBeNull();
    expect(await countsOf(id)).toMatchObject({ waiting: 0, sent: 3 });
  });

  it('keeps the code and the note on the row, and clears the sent time', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await report(A);
    expect(await row(id, A)).toMatchObject({
      status: 'queued',
      error_code: PAYMENT,
      last_error: 'Meta דיווחה שההודעה לא נמסרה (קוד 131042).',
      sent_at: null,
      attempts: 1,
    });
  });

  it('does the same for every account code, not only the payment one', async () => {
    const { id } = await sendToAll('wa_1', [A, B]);
    await report(A, LOCKED_ACCOUNT);
    expect(await campaignOf(id)).toMatchObject({ status: 'paused', note: pauseNote(LOCKED_ACCOUNT) });
    expect(await statusOf(id, A)).toBe('queued');
    expect(await statusOf(id, B)).toBe('sent');
  });

  it('a campaign paused by hand gets the note that says why it cannot go on', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await store.pauseCampaign(id, 'נעצר ידנית.');
    await report(A);
    expect(await campaignOf(id)).toMatchObject({ status: 'paused', note: pauseNote(PAYMENT) });
    expect(await statusOf(id, A)).toBe('queued');
  });

  it('a person who used up the claims is failed, and the campaign still pauses', async () => {
    const { id } = await sendToAll('wa_1', [A, B]);
    await sql`UPDATE campaign_recipients SET attempts = ${store.MAX_ATTEMPTS} WHERE campaign_id = ${id} AND phone = ${A}`;
    await report(A);
    await report(B);
    expect(await row(id, A)).toMatchObject({ status: 'failed', error_code: PAYMENT, sent_at: null });
    expect(await statusOf(id, B)).toBe('queued');
    expect((await campaignOf(id)).status).toBe('paused');
  });

  it('a person who opted out in between is not sent to again', async () => {
    const { id } = await sendToAll('wa_1', [A, B]);
    await store.finishDrained(false);
    await report(A);
    await optOut(A);
    await report(B);
    await store.resumeCampaign(id);
    expect((await drain()).sent).toEqual([B]);
    expect(await statusOf(id, A)).toBe('skipped');
  });

  describe('the same report again changes nothing more', () => {
    it('while the person waits, also after the owner pressed resume', async () => {
      const { id } = await sendToAll('wa_1', [A]);
      await report(A);
      const before = [await campaignOf(id), await row(id, A)];
      await report(A);
      expect([await campaignOf(id), await row(id, A)]).toEqual(before);

      await store.resumeCampaign(id);
      await report(A);
      expect(await campaignOf(id)).toMatchObject({ status: 'sending', note: '' });
      expect(await statusOf(id, A)).toBe('queued');
    });

    it('while the person is being sent to again, and after that message was accepted', async () => {
      const { id } = await sendToAll('wa_1', [A]);
      await report(A);
      await store.resumeCampaign(id);
      const again = (await store.claimNext(false))!;
      expect(again.attempts).toBe(2);

      await report(A);
      expect(await statusOf(id, A)).toBe('sending');
      await store.markSent(again, 'wamid.second');
      await report(A);
      expect(await row(id, A)).toMatchObject({ status: 'sent', whatsapp_message_id: 'wamid.second' });
      expect((await campaignOf(id)).status).toBe('sending');

      // A report about the second message is a new one.
      await reportId('wamid.second');
      expect(await statusOf(id, A)).toBe('queued');
      expect((await campaignOf(id)).status).toBe('paused');
    });

    it('when nobody knows what became of the second message', async () => {
      const { id } = await sendToAll('wa_1', [A]);
      await report(A);
      await store.resumeCampaign(id);
      await store.markUnknown((await store.claimNext(false))!, 'timeout');
      await report(A);
      expect(await statusOf(id, A)).toBe('unknown');
      expect((await campaignOf(id)).status).toBe('sending');
    });
  });

  it('a report about another person after resume pauses again, and nobody is lost or doubled', async () => {
    const { id } = await sendToAll('wa_1', [A, B]);
    await store.finishDrained(false);
    await report(A);
    await store.resumeCampaign(id);
    expect((await drain()).sent).toEqual([A]);
    expect((await campaignOf(id)).status).toBe('done');

    await report(B);
    expect(await campaignOf(id)).toMatchObject({ status: 'paused', note: pauseNote(PAYMENT) });
    await store.resumeCampaign(id);
    expect((await drain()).sent).toEqual([B]);
    expect(await countsOf(id)).toMatchObject({ sent: 2, waiting: 0, failed: 0 });
  });

  it('a report during a run ends the run after the person being sent to, and keeps the campaign open', async () => {
    const m = await addMessage('wa_1');
    await addPeople(A, B, C);
    const id = await start(m, 3);
    const { sent } = await drain(async (to) => {
      if (to === B) await reportId('wamid.again.' + A);
    });
    expect(sent).toEqual([A, B]);
    expect(await statusOf(id, A)).toBe('queued');
    expect(await statusOf(id, B)).toBe('sent');
    expect(await statusOf(id, C)).toBe('queued');
    expect(await campaignOf(id)).toEqual({ status: 'paused', note: pauseNote(PAYMENT), finished_at: null });
  });

  describe('when another campaign of the same message is open', () => {
    it.each(['sending', 'paused'])('(%s) the old one stays finished and the person is failed', async (status) => {
      const { id, m } = await sendToAll('wa_1', [A]);
      await store.finishDrained(false);
      const before = await campaignOf(id);
      await addPeople(B);
      const second = await start(m, 1);
      if (status === 'paused') await store.pauseCampaign(second, 'נעצר ידנית.');

      await report(A);

      expect(await campaignOf(id)).toEqual(before);
      expect(await row(id, A)).toMatchObject({ status: 'failed', error_code: PAYMENT });
      expect((await campaignOf(second)).status).toBe(status);
      expect(await statusOf(second, B)).toBe('queued');
      // Once the open one is over, the same message reaches the failed person.
      await sql`UPDATE campaigns SET status = 'done' WHERE id = ${second}`;
      expect(await store.countAudience(m)).toBe(1);
    });

    it('a trial of the same message, or a campaign of another message, does not keep it finished', async () => {
      const { id, m } = await sendToAll('wa_1', [A]);
      await store.finishDrained(false);
      await addPeople(B);
      await start(m, 1, true);
      await start(await addMessage('wa_2'), 2);
      await report(A);
      expect((await campaignOf(id)).status).toBe('paused');
      expect(await statusOf(id, A)).toBe('queued');
    });

    it('two finished campaigns of one message: the first report opens its own, the other person is failed', async () => {
      const first = await sendToAll('wa_1', [A]);
      await store.finishDrained(false);
      await addPeople(D);
      const second = await start(first.m, 1);
      await store.markSent((await store.claimNext(false))!, 'wamid.' + D);
      await store.finishDrained(false);

      await report(D);
      await report(A);
      expect((await campaignOf(second)).status).toBe('paused');
      expect(await statusOf(second, D)).toBe('queued');
      expect((await campaignOf(first.id)).status).toBe('done');
      expect(await statusOf(first.id, A)).toBe('failed');
    });
  });

  it('when the write fails nothing is half done, and the same report arriving again finishes it', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await store.finishDrained(false);
    fault.failOnce = "SET status = 'paused'";
    await expect(report(A)).rejects.toThrow('db down');
    expect((await campaignOf(id)).status).toBe('done');
    expect(await statusOf(id, A)).toBe('sent');

    await report(A);
    expect(await campaignOf(id)).toMatchObject({ status: 'paused', note: pauseNote(PAYMENT) });
    expect(await statusOf(id, A)).toBe('queued');
  });

  it('logs one masked line, with what became of the person', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await report(A);
    const lines = vi.mocked(console.info).mock.calls.map((c) => c.join(' '));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`campaign ${id}`);
    expect(lines[0]).toContain(String(PAYMENT));
    expect(lines[0]).toContain('queued');
    expect(lines[0]).not.toContain(A);
    expect(lines[0]).not.toContain('wamid.');
  });
});
