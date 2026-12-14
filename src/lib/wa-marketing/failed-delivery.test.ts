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

import { wamidRef } from '@/lib/whatsapp/log-ref';
import { failSentMessage, findSentMessage } from './campaigns';
import { handleFailedDelivery } from './failed-delivery';
import { A, B, optOut, row, sendToAll, sql, start, useCampaignDb } from './campaigns.test-helpers';

const OWN = 'own-id';

const failure = (phone: string, code: number | null, phoneNumberId = OWN) => ({
  wamid: 'wamid.' + phone,
  phoneNumberId,
  code,
});

const campaignOf = async (id: number) => (await sql`SELECT status, note FROM campaigns WHERE id = ${id}`)[0];
const blocked = async (phone: string) =>
  (await sql`SELECT 1 FROM wa_opt_outs WHERE phone = ${phone}`).length > 0;

// Payment and account codes put the person back in the queue: failed-delivery.account.test.ts.
describe('Meta failed deliveries', () => {
  useCampaignDb();
  beforeEach(() => {
    fault.failOnce = null;
    vi.restoreAllMocks();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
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

  it('a retry-later code marks the person failed and pauses nothing', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, 131056), OWN);
    expect((await row(id, A)).status).toBe('failed');
    expect((await campaignOf(id)).status).toBe('sending');
  });

  it('a report for another number changes nothing and is not logged', async () => {
    const { id } = await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, 131050, 'other-id'), OWN);
    expect((await row(id, A)).status).toBe('sent');
    expect(await blocked(A)).toBe(false);
    expect(console.info).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it.each([131050, 131049, 131042, null])(
    'a report with code %s for a message that is no campaign message changes nothing and leaves one line',
    async (code) => {
      const { id } = await sendToAll('wa_1', [A]);
      const wamid = 'wamid.cart-reminder' + A;
      await handleFailedDelivery({ wamid, phoneNumberId: OWN, code }, OWN);
      expect((await row(id, A)).status).toBe('sent');
      expect((await campaignOf(id)).status).toBe('sending');
      expect(await sql`SELECT phone FROM wa_opt_outs`).toEqual([]);
      expect(console.info).not.toHaveBeenCalled();
      const lines = vi.mocked(console.warn).mock.calls.map((c) => c.join(' '));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(String(code ?? 'none'));
      expect(lines[0]).toContain(wamidRef(wamid));
      expect(lines[0]).not.toContain(wamid);
      expect(lines[0]).not.toContain(A);
    },
  );

  it('a report that was already handled leaves one line too', async () => {
    await sendToAll('wa_1', [A]);
    await handleFailedDelivery(failure(A, 131049), OWN);
    expect(console.warn).not.toHaveBeenCalled();
    await handleFailedDelivery(failure(A, 131049), OWN);
    expect(console.info).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledTimes(1);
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
    await handleFailedDelivery(failure(A, 131049), OWN);
    const before = await row(id, A);
    await handleFailedDelivery(failure(A, 131026), OWN);
    expect(await row(id, A)).toEqual(before);
    expect(await failSentMessage('wamid.' + A, 131026)).toBeNull();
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
