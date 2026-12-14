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

import { failSentMessage, findSentMessage } from './campaigns';
import { handleFailedDelivery } from './failed-delivery';
import {
  A,
  B,
  addMessage,
  addPeople,
  optOut,
  row,
  sql,
  start,
  useCampaignDb,
} from './campaigns.test-helpers';

const OWN = 'own-id';

/** Starts a campaign and sends it to everyone, giving each person the message id `wamid.<phone>`. */
async function sendToAll(name: string, phones: string[]) {
  const { claimNext, markSent } = await import('./campaigns');
  const m = await addMessage(name);
  await addPeople(...phones);
  const id = await start(m, phones.length);
  for (let i = 0; i < phones.length; i++) {
    const claimed = (await claimNext(false))!;
    await markSent(claimed, 'wamid.' + claimed.phone);
  }
  return { id, m };
}

const failure = (phone: string, code: number | null, phoneNumberId = OWN) => ({
  wamid: 'wamid.' + phone,
  phoneNumberId,
  code,
});

const campaignOf = async (id: number) => (await sql`SELECT status, note FROM campaigns WHERE id = ${id}`)[0];
const blocked = async (phone: string) =>
  (await sql`SELECT 1 FROM wa_opt_outs WHERE phone = ${phone}`).length > 0;

describe('Meta failed deliveries', () => {
  useCampaignDb();
  beforeEach(() => {
    fault.failOnce = null;
    vi.restoreAllMocks();
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });

  it('131049 turns the person from sent to failed, with the code and the note', async () => {
    const { id } = await sendToAll('wa_1', [A, B]);
    await handleFailedDelivery(failure(A, 131049), OWN);
    expect(await row(id, A)).toMatchObject({
      status: 'failed',
      error_code: 131049,
      last_error: 'Meta דיווחה שההודעה לא נמסרה (קוד 131049).',
    });
    expect((await row(id, B)).status).toBe('sent');
    expect((await campaignOf(id)).status).toBe('sending');
    expect(await blocked(A)).toBe(false);
  });

  it('without a code the note has no code, the person fails and nothing is paused', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, null), OWN);
    expect(await row(id, A)).toMatchObject({
      status: 'failed',
      error_code: null,
      last_error: 'Meta דיווחה שההודעה לא נמסרה.',
    });
    expect((await campaignOf(id)).status).toBe('sending');
  });

  it('a person who failed with 131049 is in the audience of a later campaign of the same message', async () => {
    const { countAudience } = await import('./campaigns');
    const { id, m } = await sendToAll('wa_1', [A, B]);
    await handleFailedDelivery(failure(A, 131049), OWN);
    await sql`UPDATE campaigns SET status = 'done' WHERE id = ${id}`;
    expect(await countAudience(m)).toBe(1);
    const second = await start(m, 1);
    const rows = await sql`SELECT phone FROM campaign_recipients WHERE campaign_id = ${second}`;
    expect(rows.map((r) => r.phone)).toEqual([A]);
  });

  it('a person blocked with 131050 is not in the audience of a later campaign', async () => {
    const { countAudience } = await import('./campaigns');
    const { id, m } = await sendToAll('wa_1', [A, B]);
    await handleFailedDelivery(failure(A, 131050), OWN);
    await sql`UPDATE campaigns SET status = 'done' WHERE id = ${id}`;
    expect(await countAudience(m)).toBe(0);
  });

  it('131050 also adds the number of our own row to the do-not-message list', async () => {
    const { id } = await sendToAll('wa_1', [A, B]);
    await handleFailedDelivery(failure(A, 131050), OWN);
    expect((await row(id, A)).status).toBe('failed');
    expect(await blocked(A)).toBe(true);
    expect(await blocked(B)).toBe(false);
    expect((await campaignOf(id)).status).toBe('sending');
  });

  it('131042 also pauses the campaign, with the payment note', async () => {
    const { pauseNote } = await import('./failures');
    const { id } = await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, 131042), OWN);
    expect((await row(id, A)).status).toBe('failed');
    expect(await campaignOf(id)).toEqual({ status: 'paused', note: pauseNote(131042) });
  });

  it('any account-kind code pauses the campaign, not only 131042', async () => {
    const { pauseNote } = await import('./failures');
    const { id } = await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, 131031), OWN);
    expect(await campaignOf(id)).toEqual({ status: 'paused', note: pauseNote(131031) });
  });

  it('a retry-later code marks the person failed and pauses nothing', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, 131056), OWN);
    expect((await row(id, A)).status).toBe('failed');
    expect((await campaignOf(id)).status).toBe('sending');
  });

  it('a finished or paused campaign keeps its state when a late account failure arrives', async () => {
    const { id } = await sendToAll('wa_1', [A, B]);
    await sql`UPDATE campaigns SET status = 'done', note = 'kept' WHERE id = ${id}`;
    await handleFailedDelivery(failure(A, 131042), OWN);
    expect(await campaignOf(id)).toEqual({ status: 'done', note: 'kept' });
    expect((await row(id, A)).status).toBe('failed');

    await sql`UPDATE campaigns SET status = 'paused', note = 'by hand' WHERE id = ${id}`;
    await handleFailedDelivery(failure(B, 131042), OWN);
    expect(await campaignOf(id)).toEqual({ status: 'paused', note: 'by hand' });
  });

  it('a report for another number, or for a message that is not a campaign, changes nothing', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, 131050, 'other-id'), OWN);
    await handleFailedDelivery({ wamid: 'wamid.cart-reminder', phoneNumberId: OWN, code: 131050 }, OWN);
    expect((await row(id, A)).status).toBe('sent');
    expect(await blocked(A)).toBe(false);
    expect((await sql`SELECT count(*) AS n FROM wa_opt_outs`)[0].n).toBe(0);
    expect(console.info).not.toHaveBeenCalled();
  });

  it('a message that is not in status sent is left alone', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await sql`UPDATE campaign_recipients SET status = 'unknown' WHERE campaign_id = ${id}`;
    await handleFailedDelivery(failure(A, 131050), OWN);
    expect((await row(id, A)).status).toBe('unknown');
    expect(await blocked(A)).toBe(false);
  });

  it('the same report twice changes nothing the second time', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, 131042), OWN);
    await sql`UPDATE campaigns SET status = 'sending', note = '' WHERE id = ${id}`;
    await handleFailedDelivery(failure(A, 131042), OWN);
    expect(await campaignOf(id)).toEqual({ status: 'sending', note: '' });
    expect(await failSentMessage('wamid.' + A, 131042)).toBeNull();
    expect(console.info).toHaveBeenCalledTimes(1);
  });

  it('when the pause fails, the same report arriving again still pauses and fails the person', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    fault.failOnce = "SET status = 'paused'";
    await expect(handleFailedDelivery(failure(A, 131042), OWN)).rejects.toThrow('db down');
    expect((await row(id, A)).status).toBe('sent');
    expect((await campaignOf(id)).status).toBe('sending');

    await handleFailedDelivery(failure(A, 131042), OWN);
    expect((await row(id, A)).status).toBe('failed');
    expect((await campaignOf(id)).status).toBe('paused');
  });

  it('when the block fails, the same report arriving again blocks the number and fails the person', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    fault.failOnce = 'INSERT INTO wa_opt_outs';
    await expect(handleFailedDelivery(failure(A, 131050), OWN)).rejects.toThrow('db down');
    expect((await row(id, A)).status).toBe('sent');
    expect(await blocked(A)).toBe(false);

    await handleFailedDelivery(failure(A, 131050), OWN);
    expect(await blocked(A)).toBe(true);
    expect((await row(id, A)).status).toBe('failed');
  });

  it('when the final write fails, the same report arriving again fails the person', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    fault.failOnce = "SET status = 'failed'";
    await expect(handleFailedDelivery(failure(A, 131049), OWN)).rejects.toThrow('db down');
    expect((await row(id, A)).status).toBe('sent');

    await handleFailedDelivery(failure(A, 131049), OWN);
    expect(await row(id, A)).toMatchObject({ status: 'failed', error_code: 131049 });
  });

  it('findSentMessage finds only a row in status sent', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    expect(await findSentMessage('wamid.' + A)).toEqual({ campaignId: id, phone: A });
    expect(await findSentMessage('wamid.none')).toBeNull();
    await failSentMessage('wamid.' + A, null);
    expect(await findSentMessage('wamid.' + A)).toBeNull();
  });

  it('logs one masked line for a handled failure, never the full number or the message id', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, 131049), OWN);
    const lines = vi.mocked(console.info).mock.calls.map((c) => c.join(' '));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`campaign ${id}`);
    expect(lines[0]).toContain('131049');
    expect(lines[0]).not.toContain(A);
    expect(lines[0]).not.toContain('wamid.');
  });

  it('a person already on the do-not-message list stays there, the failure is still recorded', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await optOut(A);
    await handleFailedDelivery(failure(A, 131050), OWN);
    expect((await row(id, A)).status).toBe('failed');
    expect((await sql`SELECT count(*) AS n FROM wa_opt_outs WHERE phone = ${A}`)[0].n).toBe(1);
  });
});
