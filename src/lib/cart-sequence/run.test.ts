import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WhatsAppSendError } from '@/lib/whatsapp/client';
import { EXPIRY_MS, MAX_ATTEMPTS, RETRY_DELAY_MS } from './steps';
import type { CartSequenceRepository, DueSequence, SequenceStatus, StepClaim } from './store';
import { runCartSequences } from './run';

const NOON = new Date('2026-12-08T12:00:00+02:00');
const MINUTE = 60_000;

function dueSequence(over: Partial<DueSequence> = {}): DueSequence {
  return {
    id: 1,
    orderId: 'order-1',
    phone: '+972501234567',
    email: 'dana@example.test',
    firstName: 'דנה',
    restoreToken: 'tok123',
    createdAt: new Date(NOON.getTime() - 20 * MINUTE),
    step: 1,
    ...over,
  };
}

function setup(due: DueSequence[] = [dueSequence()]) {
  const state = {
    claim: { kind: 'claimed', attempts: 1 } as StepClaim,
    paidPhones: [] as string[],
    paidEmails: [] as string[],
    unsubscribedEmails: [] as string[],
    finished: [] as [number, SequenceStatus, string][],
    marked: [] as [number, number, string, string][],
    failedSteps: [] as [number, number, string][],
    advanced: [] as [number, number, Date][],
    retried: [] as [number, Date][],
    released: [] as number[],
  };
  const repository = {
    claimDue: vi.fn(async () => due),
    claimStep: vi.fn(async () => state.claim),
    hasPaidOrderSince: vi.fn(async (email: string, keys: string[]) =>
      state.paidEmails.includes(email) || keys.some((k) => state.paidPhones.includes(k)),
    ),
    isEmailUnsubscribedSince: vi.fn(async (email: string) => state.unsubscribedEmails.includes(email)),
    markStepSent: vi.fn(async (id: number, step: number, msg: string, status: string) => {
      state.marked.push([id, step, msg, status]);
    }),
    markStepFailed: vi.fn(async (id: number, step: number, note: string) => {
      state.failedSteps.push([id, step, note]);
    }),
    advance: vi.fn(async (id: number, step: number, at: Date) => {
      state.advanced.push([id, step, at]);
    }),
    finish: vi.fn(async (id: number, status: SequenceStatus, note: string) => {
      state.finished.push([id, status, note]);
    }),
    retryAt: vi.fn(async (id: number, at: Date) => {
      state.retried.push([id, at]);
    }),
    release: vi.fn(async (id: number) => {
      state.released.push(id);
    }),
  };
  const whatsapp = { sendTemplate: vi.fn(async () => 'wamid.1') };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const deps = {
    repository: repository as unknown as CartSequenceRepository,
    isOptedOutSince: vi.fn(async () => false),
    whatsapp,
    templates: ['step1', 'step2', 'step3'],
    dryRun: false,
    now: () => NOON,
    logger,
  };
  return { state, repository, whatsapp, logger, deps };
}

/**
 * Keeps one row per step the way claimStep's SQL does: a new or failed step is
 * claimed and goes pending, a sent one is done, and a pending one is never
 * claimed again.
 */
function withStepRows(t: ReturnType<typeof setup>) {
  const rows = new Map<number, string>();
  const repository = {
    ...t.repository,
    claimStep: vi.fn(async (_id: number, step: number): Promise<StepClaim> => {
      const status = rows.get(step);
      if (status === undefined || status === 'failed') {
        rows.set(step, 'pending');
        return { kind: 'claimed', attempts: 1 };
      }
      if (status === 'sent' || status === 'dry_run') return { kind: 'done' };
      return { kind: 'in-flight' };
    }),
    markStepSent: vi.fn(async (_id: number, step: number, _messageId: string, status: string) => {
      rows.set(step, status);
    }),
    markStepFailed: vi.fn(async (id: number, step: number, note: string) => {
      rows.set(step, 'failed');
      t.state.failedSteps.push([id, step, note]);
    }),
  };
  return { rows, repository, deps: { ...t.deps, repository: repository as unknown as CartSequenceRepository } };
}

describe('runCartSequences', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it('sends nothing and claims nothing in quiet hours', async () => {
    const summary = await runCartSequences({ ...t.deps, now: () => new Date('2026-12-08T22:00:00+02:00') });
    expect(summary.quiet).toBe(true);
    expect(t.repository.claimDue).not.toHaveBeenCalled();
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
  });

  it('stops a buyer whose paid order has the phone typed differently', async () => {
    t.state.paidPhones = ['0501234567'];
    const summary = await runCartSequences(t.deps);
    expect(t.state.finished).toContainEqual([1, 'converted', expect.any(String)]);
    expect(summary.stopped).toBe(1);
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
  });

  it('stops a buyer who paid with the same email on another order', async () => {
    t.state.paidEmails = ['dana@example.test'];
    await runCartSequences(t.deps);
    expect(t.state.finished).toContainEqual([1, 'converted', expect.any(String)]);
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
  });

  it('asks about paid orders from the sequence start, which is the order time', async () => {
    const due = dueSequence();
    t = setup([due]);
    await runCartSequences(t.deps);
    expect(t.repository.hasPaidOrderSince).toHaveBeenCalledWith(
      'dana@example.test',
      ['972501234567', '0501234567'],
      due.createdAt,
    );
  });

  it('stops a phone that opted out after its checkout', async () => {
    const due = dueSequence();
    t = setup([due]);
    t.deps.isOptedOutSince.mockResolvedValue(true);
    const summary = await runCartSequences(t.deps);
    expect(t.deps.isOptedOutSince).toHaveBeenCalledWith('+972501234567', due.createdAt);
    expect(t.state.finished).toContainEqual([1, 'opted_out', 'opted out']);
    expect(summary.stopped).toBe(1);
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
  });

  it('stops a sequence whose email unsubscribed after its checkout, without sending', async () => {
    const due = dueSequence();
    t = setup([due]);
    t.state.unsubscribedEmails = ['dana@example.test'];
    const summary = await runCartSequences(t.deps);
    expect(t.repository.isEmailUnsubscribedSince).toHaveBeenCalledWith('dana@example.test', due.createdAt);
    expect(t.state.finished).toContainEqual([1, 'opted_out', 'email unsubscribed']);
    expect(summary.stopped).toBe(1);
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
  });

  it('sends step 1 with the first name and the restore token', async () => {
    const summary = await runCartSequences(t.deps);
    expect(t.whatsapp.sendTemplate).toHaveBeenCalledWith({
      to: '+972501234567',
      templateName: 'step1',
      language: 'he',
      bodyParameters: ['דנה'],
      urlButtonSuffix: 'tok123',
    });
    expect(t.state.marked).toContainEqual([1, 1, 'wamid.1', 'sent']);
    expect(summary.sent).toBe(1);
  });

  it('sends a fallback name when the first name is empty', async () => {
    t = setup([dueSequence({ firstName: '  \n ' })]);
    await runCartSequences(t.deps);
    expect(t.whatsapp.sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ bodyParameters: ['לקוח/ה'] }),
    );
  });

  it('sends a Hebrew name with a geresh, a hyphen and a space as typed', async () => {
    t = setup([dueSequence({ firstName: 'ג׳ני-לי בר' })]);
    await runCartSequences(t.deps);
    expect(t.whatsapp.sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ bodyParameters: ['ג׳ני-לי בר'] }),
    );
  });

  it.each([
    ['a link', 'https://x.co'],
    ['a bare domain', 'www.example.com'],
    ['a name over 20 characters', 'א'.repeat(21)],
    ['digits', 'דנה 0501234567'],
    ['symbols only', '$%^&*()'],
  ])('sends the fallback name instead of %s', async (_label, firstName) => {
    t = setup([dueSequence({ firstName })]);
    await runCartSequences(t.deps);
    expect(t.whatsapp.sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ bodyParameters: ['לקוח/ה'] }),
    );
  });

  it('schedules step 2 45 minutes after step 1 was sent', async () => {
    await runCartSequences(t.deps);
    expect(t.state.advanced).toEqual([[1, 2, new Date(NOON.getTime() + 45 * MINUTE)]]);
  });

  it('finishes as done after the last configured template', async () => {
    t = setup([dueSequence({ step: 3 })]);
    await runCartSequences(t.deps);
    expect(t.whatsapp.sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ templateName: 'step3' }));
    expect(t.state.finished).toContainEqual([1, 'done', '']);
    expect(t.state.advanced).toEqual([]);
  });

  it('finishes as done when only one template is configured', async () => {
    await runCartSequences({ ...t.deps, templates: ['step1'] });
    expect(t.state.finished).toContainEqual([1, 'done', '']);
  });

  it('in dry run, records dry_run and calls nobody', async () => {
    const summary = await runCartSequences({ ...t.deps, dryRun: true });
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
    expect(t.state.marked).toContainEqual([1, 1, 'dry-run', 'dry_run']);
    expect(summary.dryRun).toBe(1);
    expect(t.state.advanced).toHaveLength(1);
  });

  it('expires a sequence older than 48 hours without sending', async () => {
    t = setup([dueSequence({ createdAt: new Date(NOON.getTime() - EXPIRY_MS - MINUTE) })]);
    const summary = await runCartSequences(t.deps);
    expect(t.state.finished).toContainEqual([1, 'expired', 'expired']);
    expect(summary.expired).toBe(1);
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
  });

  it('writes nothing when the sequence is no longer active at claim time', async () => {
    t.state.claim = { kind: 'inactive' };
    await runCartSequences(t.deps);
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
    expect(t.state.finished).toEqual([]);
    expect(t.state.advanced).toEqual([]);
    expect(t.state.retried).toEqual([]);
  });

  it('moves on without sending when the step was already sent', async () => {
    t.state.claim = { kind: 'done' };
    await runCartSequences(t.deps);
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
    expect(t.state.advanced).toHaveLength(1);
  });

  it('retries after the pending window when the earlier outcome is unknown', async () => {
    t.state.claim = { kind: 'in-flight' };
    await runCartSequences(t.deps);
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
    expect(t.state.retried).toEqual([[1, new Date(NOON.getTime() + 11 * MINUTE)]]);
    expect(t.state.advanced).toEqual([]);
  });

  it('retries a failed send in 5 minutes', async () => {
    t.whatsapp.sendTemplate.mockRejectedValue(new WhatsAppSendError('rejected', 131026));
    const summary = await runCartSequences(t.deps);
    expect(summary.failed).toBe(1);
    expect(t.state.failedSteps[0][2]).toBe('code 131026: rejected');
    expect(t.state.retried).toEqual([[1, new Date(NOON.getTime() + RETRY_DELAY_MS)]]);
    expect(t.state.finished).toEqual([]);
  });

  it('does not retry a plain error, whose outcome is unknown, and moves on', async () => {
    t.whatsapp.sendTemplate.mockRejectedValue(new Error('socket hang up'));
    const summary = await runCartSequences(t.deps);
    expect(summary.failed).toBe(1);
    expect(t.state.failedSteps[0][2]).toBe('unknown outcome: socket hang up');
    expect(t.state.retried).toEqual([]);
    expect(t.state.advanced).toHaveLength(1);
    expect(t.logger.warn).toHaveBeenCalled();
  });

  it('moves on before it marks an unknown outcome failed, and ends the step failed', async () => {
    const modelled = withStepRows(t);
    t.whatsapp.sendTemplate.mockRejectedValue(new Error('socket hang up'));
    await runCartSequences(modelled.deps);
    expect(modelled.rows.get(1)).toBe('failed');
    expect(t.state.failedSteps).toEqual([[1, 1, 'unknown outcome: socket hang up']]);
    const [advancedAt] = t.repository.advance.mock.invocationCallOrder;
    const [failedAt] = modelled.repository.markStepFailed.mock.invocationCallOrder;
    expect(advancedAt).toBeLessThan(failedAt);
  });

  it('never sends a step twice when its outcome is unknown and moving on fails', async () => {
    const modelled = withStepRows(t);
    t.whatsapp.sendTemplate.mockRejectedValue(new Error('socket hang up'));
    t.repository.advance.mockRejectedValueOnce(new Error('db down'));

    await runCartSequences(modelled.deps);
    expect(modelled.rows.get(1)).toBe('pending');

    // The sequence is still due at step 1, with the step row as the first tick left it.
    await runCartSequences(modelled.deps);
    expect(t.whatsapp.sendTemplate).toHaveBeenCalledTimes(1);
  });

  it('keeps going when marking an unknown outcome failed throws after moving on', async () => {
    t.whatsapp.sendTemplate.mockRejectedValue(new Error('socket hang up'));
    t.repository.markStepFailed.mockRejectedValue(new Error('db down for dana@example.test'));
    const summary = await runCartSequences(t.deps);
    expect(t.state.advanced).toHaveLength(1);
    expect(t.state.released).toEqual([]);
    expect(summary.failed).toBe(1);
    const logged = JSON.stringify(t.logger.error.mock.calls);
    expect(logged).toContain('db down');
    expect(logged).not.toContain('dana@example.test');
  });

  it('does not retry a send error without a code', async () => {
    t.whatsapp.sendTemplate.mockRejectedValue(new WhatsAppSendError('no message id', null));
    await runCartSequences(t.deps);
    expect(t.state.retried).toEqual([]);
    expect(t.state.advanced).toHaveLength(1);
  });

  it('advances without sending when the claim is stale', async () => {
    t.state.claim = { kind: 'stale' };
    await runCartSequences(t.deps);
    expect(t.whatsapp.sendTemplate).not.toHaveBeenCalled();
    expect(t.state.advanced).toHaveLength(1);
    expect(t.logger.warn).toHaveBeenCalled();
  });

  it('fails the sequence after the last attempt', async () => {
    t.state.claim = { kind: 'claimed', attempts: MAX_ATTEMPTS };
    t.whatsapp.sendTemplate.mockRejectedValue(new WhatsAppSendError('rejected', 131026));
    await runCartSequences(t.deps);
    expect(t.state.finished).toContainEqual([1, 'failed', 'code 131026: rejected']);
    expect(t.state.retried).toEqual([]);
  });

  it('still moves on when recording a sent step throws', async () => {
    t.repository.markStepSent.mockRejectedValue(new Error('db down'));
    const summary = await runCartSequences(t.deps);
    expect(summary.sent).toBe(1);
    expect(t.state.advanced).toHaveLength(1);
  });

  it('releases a sequence whose handling throws, and keeps going', async () => {
    t = setup([dueSequence(), dueSequence({ id: 2, phone: '+972521111111' })]);
    t.repository.hasPaidOrderSince.mockRejectedValueOnce(new Error('db down'));
    const summary = await runCartSequences(t.deps);
    expect(t.state.released).toEqual([1]);
    expect(summary.failed).toBe(1);
    expect(summary.sent).toBe(1);
  });

  it('releases what the time budget did not reach', async () => {
    t = setup([dueSequence(), dueSequence({ id: 2, phone: '+972521111111' })]);
    const ticks = [0, 0, 50_000];
    const clock = () => ticks.shift() ?? 50_000;
    const summary = await runCartSequences({ ...t.deps, clock, budgetMs: 40_000 });
    expect(summary.claimed).toBe(2);
    expect(summary.sent).toBe(1);
    expect(t.state.released).toEqual([2]);
  });

  it('never logs a full phone, an email or a first name', async () => {
    t.whatsapp.sendTemplate.mockRejectedValue(new Error('bad 972501234567 for dana@example.test'));
    await runCartSequences(t.deps);
    const logged = JSON.stringify([
      ...t.logger.info.mock.calls,
      ...t.logger.warn.mock.calls,
      ...t.logger.error.mock.calls,
    ]);
    expect(logged).not.toMatch(/\d{7,}/);
    expect(logged).not.toContain('dana@example.test');
    expect(logged).not.toContain('דנה');
    expect(t.state.failedSteps[0][2]).not.toMatch(/\d{7,}|@/);
  });
});
