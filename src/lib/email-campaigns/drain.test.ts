import { describe, expect, it, vi } from 'vitest';
import type { BatchResult } from './resend-batch';
import { PAUSE_NOTE, UNKNOWN_NOTE, type ClaimedEmail } from './campaigns';
import { RUN_BUDGET_MS, drainEmailCampaigns, type EmailDrainDeps } from './drain';

vi.mock('@/lib/db', () => ({ sql: vi.fn() }));

vi.mock('./links', () => ({
  clickUrl: (campaignId: number, email: string) => `https://shop.test/click/${campaignId}/${email}`,
  campaignUnsubscribeUrl: (email: string, campaignId: number) => `https://shop.test/unsub/${campaignId}/${email}`,
}));

const TUESDAY_NOON = new Date('2026-12-08T12:00:00+02:00');
const FRIDAY_AFTERNOON = new Date('2026-12-11T17:00:00+02:00');

function person(n: number, extra: Partial<ClaimedEmail> = {}): ClaimedEmail {
  return {
    campaignId: 7,
    email: `p${n}@example.test`,
    attempts: 1,
    firstName: `שם${n}`,
    content: {
      name: 'n',
      subject: 'נושא',
      preheader: '',
      headline: 'כותרת',
      body: 'גוף',
      buttonLabel: 'לחנות',
      buttonUrl: 'https://kidcode.org.il/',
      imageUrl: '',
    } as ClaimedEmail['content'],
    ...extra,
  };
}

function makeStore(people: ClaimedEmail[], bouncing = false) {
  return {
    expireStuck: vi.fn().mockResolvedValue(0),
    skipRefused: vi.fn().mockResolvedValue(0),
    pauseIfBouncing: vi.fn().mockResolvedValue(bouncing),
    claimBatch: vi.fn().mockResolvedValue(people),
    markSent: vi.fn().mockResolvedValue(undefined),
    markTrial: vi.fn().mockResolvedValue(undefined),
    markFailed: vi.fn().mockResolvedValue(undefined),
    markUnknown: vi.fn().mockResolvedValue(undefined),
    requeue: vi.fn().mockResolvedValue(undefined),
    pauseCampaign: vi.fn().mockResolvedValue(true),
    finishDrained: vi.fn().mockResolvedValue(undefined),
  };
}

const sent = (...ids: string[]): BatchResult => ({ kind: 'sent', ids });

function setup(
  people: ClaimedEmail[],
  results: BatchResult[] = [],
  over: Partial<EmailDrainDeps> = {},
  bouncing = false,
) {
  const store = makeStore(people, bouncing);
  const queue = [...results];
  const send = vi.fn<EmailDrainDeps['send']>(async (emails) => {
    return queue.shift() ?? sent(...emails.map((_, i) => `id${i}`));
  });
  const lines: string[] = [];
  const record = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
  const deps: EmailDrainDeps = {
    store,
    send,
    dryRun: false,
    batchSize: 100,
    senderReady: true,
    now: () => TUESDAY_NOON,
    newKey: () => 'k',
    logger: { info: record, warn: record, error: record },
    ...over,
  };
  return { store, send, deps, lines };
}

const EMPTY = { held: null, stopped: null, sent: 0, trial: 0, failed: 0, unknown: 0 };

describe('drainEmailCampaigns', () => {
  it('sends nothing in quiet time', async () => {
    const { store, send, deps } = setup([person(1)], [], { now: () => FRIDAY_AFTERNOON });

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, held: 'quiet' });
    expect(store.claimBatch).not.toHaveBeenCalled();
    expect(store.expireStuck).not.toHaveBeenCalled();
    expect(store.finishDrained).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('holds real sends while the shop address is missing, but runs a dry run', async () => {
    const held = setup([person(1)], [], { senderReady: false });
    const heldSummary = await drainEmailCampaigns(held.deps);
    expect(heldSummary).toEqual({ ...EMPTY, held: 'sender' });
    expect(held.store.claimBatch).not.toHaveBeenCalled();
    expect(held.store.expireStuck).not.toHaveBeenCalled();
    expect(held.store.finishDrained).not.toHaveBeenCalled();

    const dry = setup([person(1)], [], { senderReady: false, dryRun: true });
    const drySummary = await drainEmailCampaigns(dry.deps);
    expect(drySummary.held).toBeNull();
    expect(drySummary.trial).toBe(1);
  });

  it('marks a dry run without sending', async () => {
    const people = [person(1), person(2)];
    const { store, send, deps } = setup(people, [], { dryRun: true });

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, trial: 2 });
    expect(store.claimBatch).toHaveBeenCalledWith(100, true);
    expect(store.markTrial).toHaveBeenCalledWith(people);
    expect(send).not.toHaveBeenCalled();
    expect(store.finishDrained).toHaveBeenCalledWith(true);
  });

  it('runs housekeeping, the bounce guard and one claim of batchSize, then closes campaigns', async () => {
    const { store, deps } = setup([person(1)], [], { batchSize: 40 });

    await drainEmailCampaigns(deps);

    expect(store.expireStuck).toHaveBeenCalledTimes(1);
    expect(store.skipRefused).toHaveBeenCalledTimes(1);
    expect(store.pauseIfBouncing).toHaveBeenCalledTimes(1);
    expect(store.claimBatch).toHaveBeenCalledWith(40, false);
    expect(store.finishDrained).toHaveBeenCalledWith(false);
  });

  it('marks everyone sent with their own id', async () => {
    const people = [person(1), person(2)];
    const { store, deps } = setup(people, [sent('r1', 'r2')]);

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, sent: 2 });
    expect(store.markSent).toHaveBeenCalledTimes(1);
    expect(store.markSent).toHaveBeenCalledWith(people, ['r1', 'r2']);
  });

  it('does nothing when nobody is queued', async () => {
    const { send, store, deps } = setup([]);

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual(EMPTY);
    expect(send).not.toHaveBeenCalled();
    expect(store.finishDrained).toHaveBeenCalledTimes(1);
  });

  it('gives every email its own name, click link and unsubscribe link', async () => {
    const { send, deps } = setup([person(1), person(2)], [sent('a', 'b')]);

    await drainEmailCampaigns(deps);

    const emails = send.mock.calls[0][0];
    expect(emails).toHaveLength(2);
    expect(emails[0]).toMatchObject({ to: 'p1@example.test', toName: 'שם1', campaignId: 7 });
    expect(emails[1]).toMatchObject({ to: 'p2@example.test', toName: 'שם2', campaignId: 7 });
    expect(emails[0].html).toContain('https://shop.test/click/7/p1@example.test');
    expect(emails[0].html).toContain('https://shop.test/unsub/7/p1@example.test');
    expect(emails[1].html).toContain('https://shop.test/click/7/p2@example.test');
    expect(emails[0].html).not.toContain('p2@example.test');
    expect(emails[0].subject.startsWith('פרסומת: ')).toBe(true);
    expect(emails[0].headers['List-Unsubscribe']).toBe('<https://shop.test/unsub/7/p1@example.test>');
    expect(send.mock.calls[0][1]).toBe('k');
  });

  it('uses a fresh key per claim by default', async () => {
    const { send, deps } = setup([person(1)], [], { newKey: undefined });

    await drainEmailCampaigns(deps);

    expect(send.mock.calls[0][1]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sends a refused batch again one by one, failing only the bad address', async () => {
    const people = [person(1), person(2), person(3)];
    const { store, send, deps } = setup(people, [
      { kind: 'invalid', message: 'bad address' },
      sent('s1'),
      { kind: 'invalid', message: 'bad address two' },
      sent('s3'),
    ]);

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, sent: 2, failed: 1 });
    expect(send).toHaveBeenCalledTimes(4);
    expect(send.mock.calls.slice(1).map((c) => c[1])).toEqual(['k/0', 'k/1', 'k/2']);
    expect(send.mock.calls[2][0]).toHaveLength(1);
    expect(store.markSent).toHaveBeenNthCalledWith(1, [people[0]], ['s1']);
    expect(store.markSent).toHaveBeenNthCalledWith(2, [people[2]], ['s3']);
    expect(store.markFailed).toHaveBeenCalledTimes(1);
    expect(store.markFailed).toHaveBeenCalledWith(people[1], 'bad address two');
  });

  it('requeues on a rate limit and ends the run', async () => {
    const people = [person(1), person(2)];
    const { store, send, deps } = setup(people, [{ kind: 'rate-limited' }]);

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, stopped: 'rate-limited' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(store.requeue).toHaveBeenCalledWith(people, expect.any(String));
    expect(store.pauseCampaign).not.toHaveBeenCalled();
    expect(store.markSent).not.toHaveBeenCalled();
    expect(store.finishDrained).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['daily quota', { kind: 'quota', period: 'daily' } as BatchResult, 'quota', PAUSE_NOTE.quotaDaily],
    ['monthly quota', { kind: 'quota', period: 'monthly' } as BatchResult, 'quota', PAUSE_NOTE.quotaMonthly],
    ['a rejected key', { kind: 'auth' } as BatchResult, 'auth', PAUSE_NOTE.auth],
    ['no key configured', { kind: 'not-configured' } as BatchResult, 'auth', PAUSE_NOTE.auth],
  ])('requeues and pauses on %s, with the matching note', async (_label, result, stopped, pauseNote) => {
    const people = [person(1), person(2)];
    const { store, deps } = setup(people, [result]);

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, stopped });
    expect(store.requeue).toHaveBeenCalledWith(people, expect.any(String));
    expect(store.pauseCampaign).toHaveBeenCalledTimes(1);
    expect(store.pauseCampaign).toHaveBeenCalledWith(7, pauseNote);
  });

  it('pauses every distinct campaign in the claim', async () => {
    const people = [person(1), person(2, { campaignId: 8 }), person(3)];
    const { store, deps } = setup(people, [{ kind: 'auth' }]);

    await drainEmailCampaigns(deps);

    expect(store.pauseCampaign).toHaveBeenCalledTimes(2);
    expect(store.pauseCampaign).toHaveBeenCalledWith(7, PAUSE_NOTE.auth);
    expect(store.pauseCampaign).toHaveBeenCalledWith(8, PAUSE_NOTE.auth);
  });

  it('retries an unknown answer once with the same key, then marks unknown', async () => {
    const people = [person(1), person(2)];
    const { store, send, deps } = setup(people, [
      { kind: 'unknown', message: 'timeout' },
      { kind: 'unknown', message: 'timeout again' },
    ]);

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, unknown: 2, stopped: 'unknown' });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1]).toBe(send.mock.calls[0][1]);
    expect(store.markUnknown).toHaveBeenCalledWith(people, UNKNOWN_NOTE);
    expect(store.markSent).not.toHaveBeenCalled();
  });

  it('marks everyone sent when the retry after an unknown answer succeeds', async () => {
    const people = [person(1), person(2)];
    const { store, send, deps } = setup(people, [{ kind: 'unknown', message: 'timeout' }, sent('a', 'b')]);

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, sent: 2 });
    expect(send.mock.calls[1][1]).toBe('k');
    expect(store.markSent).toHaveBeenCalledWith(people, ['a', 'b']);
    expect(store.markUnknown).not.toHaveBeenCalled();
  });

  it('stops midway one by one on a rate limit, requeuing the failing row and the rest', async () => {
    const people = [person(1), person(2), person(3), person(4)];
    const { store, send, deps } = setup(people, [
      { kind: 'invalid', message: 'bad' },
      sent('s1'),
      { kind: 'rate-limited' },
    ]);

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, sent: 1, stopped: 'rate-limited' });
    expect(send).toHaveBeenCalledTimes(3);
    expect(store.markSent).toHaveBeenCalledWith([people[0]], ['s1']);
    expect(store.requeue).toHaveBeenCalledTimes(1);
    expect(store.requeue).toHaveBeenCalledWith(people.slice(1), expect.any(String));
    expect(store.markFailed).not.toHaveBeenCalled();
  });

  it('stops midway one by one on quota and pauses', async () => {
    const people = [person(1), person(2)];
    const { store, deps } = setup(people, [
      { kind: 'invalid', message: 'bad' },
      { kind: 'quota', period: 'daily' },
    ]);

    const summary = await drainEmailCampaigns(deps);

    expect(summary.stopped).toBe('quota');
    expect(store.requeue).toHaveBeenCalledWith(people, expect.any(String));
    expect(store.pauseCampaign).toHaveBeenCalledWith(7, PAUSE_NOTE.quotaDaily);
  });

  it('retries a single unknown answer with the same per-email key, then marks it unknown and queues the rest again', async () => {
    const people = [person(1), person(2), person(3)];
    const { store, send, deps } = setup(people, [
      { kind: 'invalid', message: 'bad' },
      { kind: 'unknown', message: 'x' },
      { kind: 'unknown', message: 'y' },
    ]);

    const summary = await drainEmailCampaigns(deps);

    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[1][1]).toBe('k/0');
    expect(send.mock.calls[2][1]).toBe('k/0');
    expect(store.markUnknown).toHaveBeenCalledWith([people[0]], UNKNOWN_NOTE);
    expect(store.markSent).not.toHaveBeenCalled();
    expect(store.requeue).toHaveBeenCalledTimes(1);
    expect(store.requeue).toHaveBeenCalledWith([people[1], people[2]], expect.any(String));
    expect(summary).toEqual({ ...EMPTY, unknown: 1, stopped: 'unknown' });
  });

  it('stops one by one after the first unknown single, so nobody after it is tried or sent twice', async () => {
    const people = [person(1), person(2), person(3), person(4)];
    const { store, send, deps } = setup(people, [
      { kind: 'invalid', message: 'bad' },
      sent('s1'),
      { kind: 'unknown', message: 'x' },
      { kind: 'unknown', message: 'y' },
    ]);

    const summary = await drainEmailCampaigns(deps);

    const singles = send.mock.calls.slice(1).map(([emails]) => emails.map((e) => e.to));
    expect(singles).toEqual([['p1@example.test'], ['p2@example.test'], ['p2@example.test']]);
    expect(store.markSent).toHaveBeenCalledTimes(1);
    expect(store.markSent).toHaveBeenCalledWith([people[0]], ['s1']);
    expect(store.markUnknown).toHaveBeenCalledWith([people[1]], UNKNOWN_NOTE);
    expect(store.requeue).toHaveBeenCalledWith([people[2], people[3]], expect.any(String));
    expect(summary).toEqual({ ...EMPTY, sent: 1, unknown: 1, stopped: 'unknown' });
  });

  it('queues nobody again when the unknown single was the last one', async () => {
    const people = [person(1)];
    const { store, deps } = setup(people, [
      { kind: 'invalid', message: 'bad' },
      { kind: 'unknown', message: 'x' },
      { kind: 'unknown', message: 'y' },
    ]);

    await drainEmailCampaigns(deps);

    expect(store.markUnknown).toHaveBeenCalledWith([people[0]], UNKNOWN_NOTE);
    expect(store.requeue).not.toHaveBeenCalled();
  });

  describe('the deadline', () => {
    /** A clock that moves forward by `stepMs` with every call to Resend. */
    function ticking(stepMs: number) {
      let at = TUESDAY_NOON.getTime();
      return { now: () => new Date(at), tick: () => void (at += stepMs) };
    }

    it('is run start plus 40 seconds', () => {
      expect(RUN_BUDGET_MS).toBe(40_000);
    });

    it('stops sending one by one at the deadline and queues the untried people again', async () => {
      const clock = ticking(15_000);
      const people = [person(1), person(2), person(3), person(4), person(5)];
      const { store, send, deps } = setup(people, [{ kind: 'invalid', message: 'bad' }], { now: clock.now });
      send.mockImplementation(async (emails) => {
        clock.tick();
        if (emails.length > 1) return { kind: 'invalid', message: 'bad' };
        return sent(`s-${emails[0].to}`);
      });

      const summary = await drainEmailCampaigns(deps);

      // The batch ends at 15 s, p1 at 30 s, p2 at 45 s: past 40 s nothing more is tried.
      const singles = send.mock.calls.slice(1).map(([emails]) => emails.map((e) => e.to));
      expect(singles).toEqual([['p1@example.test'], ['p2@example.test']]);
      expect(store.markSent).toHaveBeenNthCalledWith(1, [people[0]], ['s-p1@example.test']);
      expect(store.markSent).toHaveBeenNthCalledWith(2, [people[1]], ['s-p2@example.test']);
      expect(store.requeue).toHaveBeenCalledTimes(1);
      expect(store.requeue).toHaveBeenCalledWith(people.slice(2), expect.any(String));
      expect(summary).toEqual({ ...EMPTY, sent: 2, stopped: 'deadline' });
      expect(store.finishDrained).toHaveBeenCalledTimes(1);
    });

    it('does not ask about an unknown single again once the deadline passed', async () => {
      const clock = ticking(25_000);
      const people = [person(1), person(2)];
      const { store, send, deps } = setup(people, [], { now: clock.now });
      send.mockImplementation(async (emails) => {
        clock.tick();
        if (emails.length > 1) return { kind: 'invalid', message: 'bad' };
        return { kind: 'unknown', message: 'timeout' };
      });

      const summary = await drainEmailCampaigns(deps);

      // The batch ends at 25 s, p1's first try at 50 s: no second try, and p2 waits for the next run.
      expect(send).toHaveBeenCalledTimes(2);
      expect(store.markUnknown).toHaveBeenCalledWith([people[0]], UNKNOWN_NOTE);
      expect(store.requeue).toHaveBeenCalledWith([people[1]], expect.any(String));
      expect(summary).toEqual({ ...EMPTY, unknown: 1, stopped: 'unknown' });
    });

    it('the requeue notes carry no address', async () => {
      const clock = ticking(30_000);
      const people = [person(1), person(2), person(3)];
      const { store, send, deps } = setup(people, [], { now: clock.now });
      send.mockImplementation(async (emails) => {
        clock.tick();
        return emails.length > 1 ? { kind: 'invalid', message: 'bad' } : sent('s');
      });

      await drainEmailCampaigns(deps);

      const note = String(store.requeue.mock.calls[0][1]);
      expect(note).not.toContain('@');
      expect(note.trim()).not.toBe('');
    });
  });

  it('stops when the bounce guard pauses the campaign', async () => {
    const { store, send, deps } = setup([person(1)], [], {}, true);

    const summary = await drainEmailCampaigns(deps);

    expect(summary).toEqual({ ...EMPTY, stopped: 'bounces' });
    expect(store.claimBatch).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(store.finishDrained).toHaveBeenCalledTimes(1);
  });

  it('closes finished campaigns even after a failure, and rethrows', async () => {
    const { store, deps, lines } = setup([person(1)], [sent('a')]);
    store.markSent.mockRejectedValue(new Error('db down for p1@example.test'));

    await expect(drainEmailCampaigns(deps)).rejects.toThrow('db down');

    expect(store.finishDrained).toHaveBeenCalledTimes(1);
    expect(lines.join('\n')).not.toContain('p1@example.test');
  });

  it('logs one summary line without addresses or subjects', async () => {
    const { deps, lines } = setup([person(1), person(2)], [sent('a', 'b')]);

    await drainEmailCampaigns(deps);

    const info = lines.filter((l) => l.includes('sent'));
    expect(info).toHaveLength(1);
    expect(info[0]).toContain('"sent":2');
    expect(info[0]).not.toContain('@');
    expect(info[0]).not.toContain('נושא');
  });
});
