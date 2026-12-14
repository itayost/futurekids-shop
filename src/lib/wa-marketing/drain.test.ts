import { describe, expect, it, vi } from 'vitest';
import { WhatsAppSendError, WhatsAppTokenError } from '@/lib/whatsapp/graph';
import { pauseNote } from './failures';
import type { ClaimedRecipient } from './campaigns';
import { drainCampaigns, templateSendInput, type DrainDeps } from './drain';

const TUESDAY_NOON = new Date('2026-12-08T12:00:00+02:00');
const TUESDAY_NIGHT = new Date('2026-12-08T22:00:00+02:00');
const FRIDAY_AFTERNOON = new Date('2026-12-11T17:00:00+02:00');

function person(n: number, extra: Partial<ClaimedRecipient> = {}): ClaimedRecipient {
  return {
    campaignId: 1,
    phone: `+9725012${String(10000 + n)}`,
    attempts: 1,
    firstName: 'דנה',
    templateName: 'wa_sale',
    usesName: true,
    imageUrl: 'https://blob.example.test/a.png',
    ...extra,
  };
}

function makeStore(people: ClaimedRecipient[], used = 0) {
  const queue = [...people];
  return {
    expireStuck: vi.fn().mockResolvedValue(0),
    skipOptedOut: vi.fn().mockResolvedValue(0),
    usedInLastDay: vi.fn().mockResolvedValue(used),
    claimNext: vi.fn(async () => queue.shift() ?? null),
    markSent: vi.fn().mockResolvedValue(undefined),
    markTrial: vi.fn().mockResolvedValue(undefined),
    markFailed: vi.fn().mockResolvedValue(undefined),
    markUnknown: vi.fn().mockResolvedValue(undefined),
    requeue: vi.fn().mockResolvedValue(undefined),
    pauseCampaign: vi.fn().mockResolvedValue(true),
    finishDrained: vi.fn().mockResolvedValue(undefined),
  };
}

function setup(
  people: ClaimedRecipient[],
  over: Partial<DrainDeps> = {},
  used = 0,
) {
  const store = makeStore(people, used);
  const sendTemplate = vi.fn().mockResolvedValue('wamid.OK');
  const recordBlock = vi.fn().mockResolvedValue(undefined);
  const lines: string[] = [];
  const record = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
  const deps: DrainDeps = {
    store,
    whatsapp: { sendTemplate },
    recordBlock,
    dryRun: false,
    sendsPerMinute: 30,
    dailyCap: 200,
    now: () => TUESDAY_NOON,
    logger: { info: record, warn: record, error: record },
    ...over,
  };
  return { store, sendTemplate, recordBlock, deps, lines };
}

describe('drainCampaigns', () => {
  it.each([
    ['Friday 17:00', FRIDAY_AFTERNOON],
    ['Tuesday 22:00', TUESDAY_NIGHT],
  ])('in quiet hours claims nothing (%s)', async (_label, at) => {
    const { store, sendTemplate, deps } = setup([person(1)], { now: () => at });

    const summary = await drainCampaigns(deps);

    expect(summary).toEqual({ held: 'quiet', stopped: null, sent: 0, trial: 0, failed: 0, unknown: 0 });
    expect(store.claimNext).not.toHaveBeenCalled();
    expect(store.expireStuck).not.toHaveBeenCalled();
    expect(store.skipOptedOut).not.toHaveBeenCalled();
    expect(store.finishDrained).not.toHaveBeenCalled();
    expect(sendTemplate).not.toHaveBeenCalled();
  });

  it('stops claiming when quiet hours begin in the middle of a run', async () => {
    const { store, sendTemplate, deps } = setup([person(1), person(2), person(3)]);
    deps.now = () => (sendTemplate.mock.calls.length >= 1 ? TUESDAY_NIGHT : TUESDAY_NOON);

    const summary = await drainCampaigns(deps);

    expect(summary.sent).toBe(1);
    expect(summary.stopped).toBe('quiet');
    expect(store.claimNext).toHaveBeenCalledTimes(1);
    expect(store.finishDrained).toHaveBeenCalledTimes(1);
  });

  it('stops when the time budget is used up, checking before each person', async () => {
    let time = 0;
    const { store, sendTemplate, deps } = setup([person(1), person(2), person(3)], {
      clock: () => time,
      budgetMs: 40_000,
    });
    sendTemplate.mockImplementation(async () => {
      time += 30_000;
      return 'wamid.OK';
    });

    const summary = await drainCampaigns(deps);

    expect(summary.sent).toBe(2);
    expect(summary.stopped).toBe('time');
    expect(store.claimNext).toHaveBeenCalledTimes(2);
    expect(store.finishDrained).toHaveBeenCalledTimes(1);
  });

  it('sends at most sendsPerMinute, and never past the daily cap', async () => {
    const people = Array.from({ length: 50 }, (_, i) => person(i));
    const rate = setup(people, { sendsPerMinute: 30, dailyCap: 200 }, 0);
    expect((await drainCampaigns(rate.deps)).sent).toBe(30);

    const nearCap = setup(
      Array.from({ length: 50 }, (_, i) => person(i)),
      { sendsPerMinute: 30, dailyCap: 200 },
      190,
    );
    const summary = await drainCampaigns(nearCap.deps);
    expect(summary.sent).toBe(10);
    expect(nearCap.sendTemplate).toHaveBeenCalledTimes(10);
    expect(nearCap.store.usedInLastDay).toHaveBeenCalledTimes(1);
    expect(nearCap.store.usedInLastDay).toHaveBeenCalledWith(false);

    const atCap = setup([person(1)], {}, 200);
    const held = await drainCampaigns(atCap.deps);
    expect(held.held).toBe('cap');
    expect(held.sent).toBe(0);
    expect(atCap.store.claimNext).not.toHaveBeenCalled();
    expect(atCap.sendTemplate).not.toHaveBeenCalled();
    // Housekeeping and closing finished campaigns still happen at the cap.
    expect(atCap.store.expireStuck).toHaveBeenCalledTimes(1);
    expect(atCap.store.skipOptedOut).toHaveBeenCalledTimes(1);
    expect(atCap.store.finishDrained).toHaveBeenCalledWith(false);
  });

  it('missing payment method: one attempt, campaign paused with the reason, the person back in the queue', async () => {
    const first = person(1);
    const { store, sendTemplate, deps } = setup([first, person(2)]);
    sendTemplate.mockRejectedValue(new WhatsAppSendError('x', 131042));

    const summary = await drainCampaigns(deps);

    expect(sendTemplate).toHaveBeenCalledTimes(1);
    expect(store.requeue).toHaveBeenCalledTimes(1);
    expect(store.requeue).toHaveBeenCalledWith(first, expect.stringContaining('131042'), 131042);
    expect(store.pauseCampaign).toHaveBeenCalledWith(1, pauseNote(131042));
    expect(summary.stopped).toBe('account');
    expect(summary.failed).toBe(0);
    expect(summary.sent).toBe(0);
    expect(store.markFailed).not.toHaveBeenCalled();
    expect(store.finishDrained).toHaveBeenCalledTimes(1);
  });

  it('on an account failure the pause is tried even when the requeue failed', async () => {
    const { store, sendTemplate, deps } = setup([person(1)]);
    sendTemplate.mockRejectedValue(new WhatsAppSendError('x', 131042));
    store.requeue.mockRejectedValue(new Error('db'));

    const summary = await drainCampaigns(deps);

    expect(store.requeue).toHaveBeenCalledTimes(1);
    expect(store.pauseCampaign).toHaveBeenCalledTimes(1);
    expect(summary.stopped).toBe('account');
  });

  it('a timeout marks the person unknown, ends the run and is not put back in the queue', async () => {
    const first = person(1);
    const { store, sendTemplate, deps } = setup([first, person(2)]);
    sendTemplate.mockRejectedValue(new WhatsAppSendError('timed out', null));

    const summary = await drainCampaigns(deps);

    expect(store.markUnknown).toHaveBeenCalledTimes(1);
    expect(store.markUnknown).toHaveBeenCalledWith(first, 'timed out');
    expect(store.requeue).not.toHaveBeenCalled();
    expect(store.markFailed).not.toHaveBeenCalled();
    expect(sendTemplate).toHaveBeenCalledTimes(1);
    expect(summary.stopped).toBe('unknown');
    expect(summary.unknown).toBe(1);
    expect(store.finishDrained).toHaveBeenCalledTimes(1);
  });

  it('a person Meta cannot reach is marked failed and the next one is sent', async () => {
    const first = person(1);
    const { store, sendTemplate, deps } = setup([first, person(2)]);
    sendTemplate.mockRejectedValueOnce(new WhatsAppSendError('not reachable', 131026));

    const summary = await drainCampaigns(deps);

    expect(store.markFailed).toHaveBeenCalledTimes(1);
    expect(store.markFailed).toHaveBeenCalledWith(first, expect.stringContaining('131026'), 131026);
    expect(sendTemplate).toHaveBeenCalledTimes(2);
    expect(store.markSent).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ failed: 1, sent: 1, stopped: null });
  });

  it('131050 adds the number to the do-not-message list', async () => {
    const first = person(1);
    const { store, sendTemplate, recordBlock, deps } = setup([first, person(2)]);
    sendTemplate.mockRejectedValueOnce(new WhatsAppSendError('blocked marketing', 131050));

    const summary = await drainCampaigns(deps);

    expect(store.markFailed).toHaveBeenCalledWith(first, expect.any(String), 131050);
    expect(recordBlock).toHaveBeenCalledTimes(1);
    expect(recordBlock).toHaveBeenCalledWith(first.phone);
    expect(summary).toMatchObject({ failed: 1, sent: 1, stopped: null });
  });

  it('131050: each write is guarded on its own, and the run ends if one failed', async () => {
    const { store, sendTemplate, recordBlock, deps } = setup([person(1), person(2)]);
    sendTemplate.mockRejectedValue(new WhatsAppSendError('blocked marketing', 131050));
    store.markFailed.mockRejectedValue(new Error('db'));

    const summary = await drainCampaigns(deps);

    expect(recordBlock).toHaveBeenCalledTimes(1);
    expect(summary.stopped).toBe('unknown');
    expect(summary.failed).toBe(0);
    expect(sendTemplate).toHaveBeenCalledTimes(1);
  });

  it('a retry-later answer puts the person back and ends the run', async () => {
    const first = person(1);
    const { store, sendTemplate, deps } = setup([first, person(2)]);
    sendTemplate.mockRejectedValue(new WhatsAppSendError('rate limit', 130429));

    const summary = await drainCampaigns(deps);

    expect(store.requeue).toHaveBeenCalledWith(first, expect.stringContaining('rate limit'), 130429);
    expect(store.pauseCampaign).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ stopped: 'retry-later', failed: 0, sent: 0 });
    expect(sendTemplate).toHaveBeenCalledTimes(1);
  });

  it('a missing access token requeues with no code and ends the run', async () => {
    const first = person(1);
    const { store, sendTemplate, deps } = setup([first]);
    sendTemplate.mockRejectedValue(new WhatsAppTokenError('no token'));

    const summary = await drainCampaigns(deps);

    expect(store.requeue).toHaveBeenCalledWith(first, 'no token', null);
    expect(summary.stopped).toBe('retry-later');
  });

  it('a message that was sent but could not be recorded is not sent again', async () => {
    const { store, sendTemplate, deps } = setup([person(1), person(2)]);
    store.markSent.mockRejectedValueOnce(new Error('db'));

    const summary = await drainCampaigns(deps);

    expect(sendTemplate).toHaveBeenCalledTimes(1);
    expect(store.markSent).toHaveBeenCalledTimes(1);
    expect(store.requeue).not.toHaveBeenCalled();
    expect(store.markFailed).not.toHaveBeenCalled();
    expect(store.markUnknown).not.toHaveBeenCalled();
    expect(summary.sent).toBe(1);
    expect(summary.stopped).toBe('unknown');
    expect(store.finishDrained).toHaveBeenCalledTimes(1);
  });

  it('a failure while recording a failed person is not repeated and ends the run', async () => {
    const { store, sendTemplate, deps } = setup([person(1), person(2)]);
    sendTemplate.mockRejectedValue(new WhatsAppSendError('not reachable', 131026));
    store.markFailed.mockRejectedValue(new Error('db'));

    const summary = await drainCampaigns(deps);

    expect(store.markFailed).toHaveBeenCalledTimes(1);
    expect(store.requeue).not.toHaveBeenCalled();
    expect(summary.stopped).toBe('unknown');
    expect(summary.failed).toBe(0);
  });

  it('dry run calls Meta for nobody and marks everyone as a trial', async () => {
    const people = [person(1), person(2), person(3)];
    const { store, sendTemplate, deps } = setup(people, { dryRun: true });

    const summary = await drainCampaigns(deps);

    expect(sendTemplate).not.toHaveBeenCalled();
    expect(store.markTrial).toHaveBeenCalledTimes(3);
    expect(store.markTrial).toHaveBeenCalledWith(people[0]);
    expect(store.markSent).not.toHaveBeenCalled();
    expect(store.claimNext).toHaveBeenCalledWith(true);
    expect(store.usedInLastDay).toHaveBeenCalledWith(true);
    expect(summary).toMatchObject({ trial: 3, sent: 0, failed: 0 });
  });

  it('no log line contains a full phone number', async () => {
    const people = [person(1), person(2), person(3), person(4)];
    const { sendTemplate, deps, lines } = setup(people);
    sendTemplate
      .mockResolvedValueOnce('wamid.OK')
      .mockRejectedValueOnce(new WhatsAppSendError(`cannot reach ${people[1].phone}`, 131026))
      .mockRejectedValueOnce(new WhatsAppSendError(`blocked ${people[2].phone}`, 131050))
      .mockRejectedValueOnce(new WhatsAppSendError(`timeout for ${people[3].phone}`, null));

    await drainCampaigns(deps);

    expect(lines.length).toBeGreaterThan(0);
    const all = lines.join('\n');
    for (const p of people) expect(all).not.toContain(p.phone);
    expect(all).not.toMatch(/\+?972\d{9}/);
  });

  it('logs one summary line only when someone was claimed or the run stopped early', async () => {
    const idle = setup([]);
    await drainCampaigns(idle.deps);
    expect(idle.lines).toEqual([]);

    const busy = setup([person(1)]);
    await drainCampaigns(busy.deps);
    expect(busy.lines).toHaveLength(1);
    expect(busy.lines[0]).toContain('"sent":1');
  });

  it('closes drained campaigns even when the loop throws', async () => {
    const { store, deps } = setup([person(1)]);
    store.claimNext.mockRejectedValue(new Error('db down'));

    await expect(drainCampaigns(deps)).rejects.toThrow('db down');
    expect(store.finishDrained).toHaveBeenCalledTimes(1);
  });

  it('cuts a stored note to 300 characters', async () => {
    const { store, sendTemplate, deps } = setup([person(1)]);
    sendTemplate.mockRejectedValue(new WhatsAppSendError('x'.repeat(900), 131026));

    await drainCampaigns(deps);

    const note = store.markFailed.mock.calls[0][1] as string;
    expect(note.length).toBeLessThanOrEqual(300);
  });
});

describe('templateSendInput', () => {
  const base = {
    phone: '+972501234567',
    firstName: 'דנה',
    templateName: 'wa_sale',
    usesName: true,
    imageUrl: 'https://blob.example.test/a.png',
  };

  it('maps a message with a name and an image', () => {
    expect(templateSendInput(base)).toEqual({
      to: '+972501234567',
      templateName: 'wa_sale',
      language: 'he',
      bodyParameters: ['דנה'],
      headerImageUrl: 'https://blob.example.test/a.png',
    });
  });

  it('has no body parameter without a name and no header key without an image', () => {
    const input = templateSendInput({ ...base, usesName: false, imageUrl: null });
    expect(input.bodyParameters).toEqual([]);
    expect('headerImageUrl' in input).toBe(false);
  });

  it('falls back to the plain name for a first name that is not a name', () => {
    expect(templateSendInput({ ...base, firstName: 'http://x.test' }).bodyParameters).toEqual(['לקוח/ה']);
  });
});
