import { describe, expect, it, vi } from 'vitest';
import { REQUEST_TIMEOUT_MS, type BatchResult, type OutgoingEmail } from './resend-batch';
import { PAUSE_NOTE, UNKNOWN_NOTE, type ClaimedEmail } from './campaigns';
import {
  FUNCTION_LIMIT_MS,
  LAST_SEND_START_MS,
  WRITE_MARGIN_MS,
  drainEmailCampaigns,
  type EmailDrainDeps,
} from './drain';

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

  it.each([
    ['a rate limit', { kind: 'rate-limited' } as BatchResult],
    ['a daily quota', { kind: 'quota', period: 'daily' } as BatchResult],
    ['a rejected key', { kind: 'auth' } as BatchResult],
    ['a refusal', { kind: 'invalid', message: 'bad' } as BatchResult],
  ])(
    'keeps a single unknown when the retry with its key answers %s, and queues only the people after it',
    async (_label, retry) => {
      // The first try may have gone out: queueing this person again would email them twice.
      const people = [person(1), person(2), person(3)];
      const { store, send, deps } = setup(people, [
        { kind: 'invalid', message: 'bad batch' },
        { kind: 'unknown', message: 'timeout' },
        retry,
      ]);

      const summary = await drainEmailCampaigns(deps);

      expect(send).toHaveBeenCalledTimes(3);
      expect(send.mock.calls[2][1]).toBe('k/0');
      expect(store.markUnknown).toHaveBeenCalledWith([people[0]], UNKNOWN_NOTE);
      expect(store.requeue).toHaveBeenCalledTimes(1);
      expect(store.requeue).toHaveBeenCalledWith([people[1], people[2]], expect.any(String));
      expect(store.markFailed).not.toHaveBeenCalled();
      expect(store.markSent).not.toHaveBeenCalled();
      expect(store.pauseCampaign).not.toHaveBeenCalled();
      expect(summary).toEqual({ ...EMPTY, unknown: 1, stopped: 'unknown' });
    },
  );

  it('marks a single sent when the retry after an unknown answer is sent, and goes on', async () => {
    const people = [person(1), person(2)];
    const { store, send, deps } = setup(people, [
      { kind: 'invalid', message: 'bad batch' },
      { kind: 'unknown', message: 'timeout' },
      sent('s1'),
      sent('s2'),
    ]);

    const summary = await drainEmailCampaigns(deps);

    expect(send.mock.calls.slice(1).map((c) => c[1])).toEqual(['k/0', 'k/0', 'k/1']);
    expect(store.markSent).toHaveBeenNthCalledWith(1, [people[0]], ['s1']);
    expect(store.markSent).toHaveBeenNthCalledWith(2, [people[1]], ['s2']);
    expect(store.markUnknown).not.toHaveBeenCalled();
    expect(summary).toEqual({ ...EMPTY, sent: 2 });
  });

  describe('the time limit', () => {
    const START = TUESDAY_NOON.getTime();
    const UNKNOWN: BatchResult = { kind: 'unknown', message: 'timeout' };

    /**
     * A fake clock: the claim ends `claimAtMs` after the run began and every call to Resend
     * takes `callMs`, at worst the whole fetch timeout. Records, in ms since the run began,
     * when each call starts and when each write happens.
     */
    function timed(
      people: ClaimedEmail[],
      answer: (emails: OutgoingEmail[]) => BatchResult,
      { claimAtMs = 0, callMs = REQUEST_TIMEOUT_MS } = {},
    ) {
      let at = START;
      const elapsed = () => at - START;
      const run = setup(people, [], { now: () => new Date(at) });
      const starts: number[] = [];
      const writes: number[] = [];
      run.store.claimBatch.mockImplementation(async () => {
        at = START + claimAtMs;
        return people;
      });
      run.send.mockImplementation(async (emails) => {
        starts.push(elapsed());
        at += callMs;
        return answer(emails);
      });
      for (const write of ['markSent', 'markFailed', 'markUnknown', 'requeue', 'pauseCampaign', 'finishDrained'] as const) {
        run.store[write].mockImplementation(async () => void writes.push(elapsed()));
      }
      return { ...run, starts, writes };
    }

    /** The batch is refused, so the loop goes one by one; each single answers `single`. */
    const refusedBatch =
      (single: (email: OutgoingEmail) => BatchResult) =>
      (emails: OutgoingEmail[]): BatchResult =>
        emails.length > 1 ? { kind: 'invalid', message: 'bad' } : single(emails[0]);

    it('starts no call later than 35 s: the fetch timeout and 5 s of writes still fit in the 60 s limit', () => {
      expect(FUNCTION_LIMIT_MS).toBe(60_000);
      expect(REQUEST_TIMEOUT_MS).toBe(20_000);
      expect(WRITE_MARGIN_MS).toBe(5_000);
      expect(LAST_SEND_START_MS).toBe(FUNCTION_LIMIT_MS - REQUEST_TIMEOUT_MS - WRITE_MARGIN_MS);
      expect(LAST_SEND_START_MS).toBe(35_000);
    });

    it("takes the function limit from the cron route's maxDuration", async () => {
      const route = await import('@/app/api/cron/email-drain-campaigns/route');
      expect(route.maxDuration * 1000).toBe(FUNCTION_LIMIT_MS);
    });

    it('stops one by one before a single that would start after 35 s, and queues the untried people again', async () => {
      const people = [person(1), person(2), person(3), person(4), person(5)];
      const run = timed(people, refusedBatch((e) => sent(`s-${e.to}`)), { callMs: 12_000 });

      const summary = await drainEmailCampaigns(run.deps);

      // The batch starts at 0 s, p1 at 12 s, p2 at 24 s; p3 would start at 36 s.
      expect(run.starts).toEqual([0, 12_000, 24_000]);
      expect(run.store.markSent).toHaveBeenNthCalledWith(1, [people[0]], ['s-p1@example.test']);
      expect(run.store.markSent).toHaveBeenNthCalledWith(2, [people[1]], ['s-p2@example.test']);
      expect(run.store.requeue).toHaveBeenCalledTimes(1);
      expect(run.store.requeue).toHaveBeenCalledWith(people.slice(2), expect.any(String));
      expect(summary).toEqual({ ...EMPTY, sent: 2, stopped: 'deadline' });
      expect(run.store.finishDrained).toHaveBeenCalledTimes(1);
    });

    it('still starts a call at exactly 35 s', async () => {
      const run = timed([person(1)], () => sent('a'), { claimAtMs: LAST_SEND_START_MS });

      const summary = await drainEmailCampaigns(run.deps);

      expect(run.starts).toEqual([35_000]);
      expect(summary).toEqual({ ...EMPTY, sent: 1 });
    });

    it('sends no batch when the claim ends after 35 s, and queues everyone again', async () => {
      const people = [person(1), person(2)];
      const run = timed(people, () => sent('a', 'b'), { claimAtMs: LAST_SEND_START_MS + 1 });

      const summary = await drainEmailCampaigns(run.deps);

      expect(run.send).not.toHaveBeenCalled();
      expect(run.store.requeue).toHaveBeenCalledTimes(1);
      expect(run.store.requeue).toHaveBeenCalledWith(people, expect.any(String));
      expect(summary).toEqual({ ...EMPTY, stopped: 'deadline' });
    });

    it('does not retry an unknown batch when the retry would start after 35 s: everyone is unknown', async () => {
      const people = [person(1), person(2)];
      const run = timed(people, () => UNKNOWN, { claimAtMs: 16_000 });

      const summary = await drainEmailCampaigns(run.deps);

      // The batch starts at 16 s and times out at 36 s.
      expect(run.starts).toEqual([16_000]);
      expect(run.store.markUnknown).toHaveBeenCalledWith(people, UNKNOWN_NOTE);
      expect(run.store.requeue).not.toHaveBeenCalled();
      expect(summary).toEqual({ ...EMPTY, unknown: 2, stopped: 'unknown' });
    });

    it('does not retry an unknown single when the retry would start after 35 s: the person is unknown', async () => {
      const people = [person(1), person(2)];
      const run = timed(people, refusedBatch(() => UNKNOWN), { callMs: 18_000 });

      const summary = await drainEmailCampaigns(run.deps);

      // The batch starts at 0 s, p1's first try at 18 s; its retry would start at 36 s.
      expect(run.starts).toEqual([0, 18_000]);
      expect(run.store.markUnknown).toHaveBeenCalledWith([people[0]], UNKNOWN_NOTE);
      expect(run.store.requeue).toHaveBeenCalledWith([people[1]], expect.any(String));
      expect(summary).toEqual({ ...EMPTY, unknown: 1, stopped: 'unknown' });
    });

    it.each<[string, (emails: OutgoingEmail[]) => BatchResult]>([
      ['an unknown batch', () => UNKNOWN],
      ['a refused batch with unknown singles', refusedBatch(() => UNKNOWN)],
      ['a refused batch with sent singles', refusedBatch((e) => sent(`s-${e.to}`))],
      ['a refused batch with refused singles', () => ({ kind: 'invalid', message: 'bad' })],
      ['a rate limit', () => ({ kind: 'rate-limited' })],
    ])('with %s and every call taking the whole fetch timeout, the last write is before 60 s', async (_label, answer) => {
      for (const claimAtMs of [0, 5_000, 15_000, 16_000, 30_000, 35_000, 39_000]) {
        const run = timed([person(1), person(2), person(3)], answer, { claimAtMs });

        await drainEmailCampaigns(run.deps);

        expect(Math.max(0, ...run.starts)).toBeLessThanOrEqual(LAST_SEND_START_MS);
        expect(run.writes.length).toBeGreaterThan(0);
        expect(Math.max(...run.writes)).toBeLessThanOrEqual(FUNCTION_LIMIT_MS - WRITE_MARGIN_MS);
        expect(Math.max(...run.writes)).toBeLessThan(FUNCTION_LIMIT_MS);
      }
    });

    it('the requeue notes carry no address', async () => {
      const people = [person(1), person(2), person(3)];
      const run = timed(people, refusedBatch(() => sent('s')), { callMs: 30_000 });

      await drainEmailCampaigns(run.deps);

      const note = String(run.store.requeue.mock.calls[0][1]);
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
