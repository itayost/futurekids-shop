import { describe, expect, test } from 'vitest';
import { aMessage, aSend } from '@/components/admin/whatsapp/testing';
import { UNKNOWN_OUTCOME_NOTE } from '@/lib/wa-marketing/message-notes';
import {
  attention,
  currentSend,
  groupMessages,
  nextStep,
  reachedBy,
  sendDays,
  stageOf,
  waitingFor,
  type SendingState,
} from './whatsapp';

const state = (over: Partial<SendingState> = {}): SendingState => ({ messages: [], campaigns: [], dryRun: false, ...over });

describe('stageOf', () => {
  test.each([
    ['draft', { status: 'draft' }],
    ['unclear', { status: 'draft', statusNote: UNKNOWN_OUTCOME_NOTE }],
    ['checking', { status: 'pending' }],
    ['rejected', { status: 'rejected' }],
    ['unavailable', { status: 'unavailable' }],
    ['ready', { status: 'approved' }],
  ] as const)('%s, before any send', (stage, over) => {
    expect(stageOf(aMessage(1, over), state())).toBe(stage);
  });

  test.each([
    ['sending', 'sending'],
    ['stopped', 'paused'],
    ['sent', 'done'],
  ] as const)('%s, once it was sent', (stage, status) => {
    expect(stageOf(aMessage(1), state({ campaigns: [aSend(5, 1, { status })] }))).toBe(stage);
  });

  test('a send that went out counts even after Meta takes the message away', () => {
    const campaigns = [aSend(5, 1, { status: 'done' })];
    expect(stageOf(aMessage(1, { status: 'unavailable' }), state({ campaigns }))).toBe('sent');
  });

  test('an open send comes before a newer one that ended, and a real one before practice', () => {
    const open = aSend(5, 1, { status: 'paused' });
    expect(currentSend(1, state({ campaigns: [aSend(6, 1, { status: 'done' }), open] }))).toBe(open);
    const practice = aSend(7, 1, { status: 'sending', dryRun: true });
    expect(currentSend(1, state({ dryRun: true, campaigns: [practice, open] }))).toBe(open);
    expect(currentSend(2, state({ campaigns: [open] }))).toBeNull();
  });

  test('practice counts only while the site practises', () => {
    const campaigns = [aSend(5, 1, { status: 'done', dryRun: true })];
    expect(stageOf(aMessage(1), state({ campaigns, dryRun: true }))).toBe('sent');
    expect(stageOf(aMessage(1), state({ campaigns, dryRun: false }))).toBe('ready');
  });

  test('a real send shows while the site practises', () => {
    const campaigns = [aSend(5, 1, { status: 'done' })];
    expect(stageOf(aMessage(1), state({ campaigns, dryRun: true }))).toBe('sent');
  });
});

describe('reachedBy', () => {
  test('adds up every real send of the message', () => {
    const campaigns = [
      aSend(6, 1, { status: 'done', counts: { sent: 3 } }),
      aSend(5, 1, { status: 'done', counts: { sent: 121, failed: 3 } }),
      aSend(4, 2, { status: 'done', counts: { sent: 50 } }),
      aSend(3, 1, { status: 'done', dryRun: true, counts: { trial: 99 } }),
    ];
    expect(reachedBy(1, state({ campaigns }))).toBe(124);
    expect(reachedBy(1, state({ campaigns, dryRun: true }))).toBe(124);
  });
});

describe('groupMessages', () => {
  const ids = (groups: ReturnType<typeof groupMessages>) =>
    Object.fromEntries(Object.entries(groups).map(([group, messages]) => [group, messages.map(({ id }) => id)]));

  test('by whose turn it is', () => {
    const messages = [
      aMessage(1),
      aMessage(2, { status: 'rejected' }),
      aMessage(3, { status: 'unavailable' }),
      aMessage(4),
      aMessage(5, { status: 'pending' }),
      aMessage(6, { status: 'draft', statusNote: UNKNOWN_OUTCOME_NOTE }),
      aMessage(7, { status: 'draft' }),
      aMessage(8),
      aMessage(9),
    ];
    const campaigns = [
      aSend(1, 4, { status: 'paused' }),
      aSend(2, 8, { status: 'done' }),
      aSend(3, 9, { status: 'sending' }),
    ];
    expect(ids(groupMessages(state({ messages, campaigns })))).toEqual({
      sending: [9],
      // What was stopped halfway is the most urgent.
      waiting: [4, 1, 2, 3],
      checking: [5, 6],
      drafts: [7],
      sent: [8],
      replaced: [],
    });
  });

  test('the last one sent comes first', () => {
    const messages = [aMessage(2), aMessage(1)];
    const campaigns = [aSend(9, 1, { status: 'done' }), aSend(3, 2, { status: 'done', createdAt: '2026-12-06T10:00:00.000Z' })];
    expect(ids(groupMessages(state({ messages, campaigns }))).sent).toEqual([1, 2]);
  });

  describe('a message that was fixed', () => {
    const groupsWith = (old: Parameters<typeof aMessage>[1], fix: Parameters<typeof aMessage>[1], campaigns = [] as ReturnType<typeof aSend>[]) =>
      ids(groupMessages(state({ messages: [aMessage(2, { fixesId: 1, ...fix }), aMessage(1, old)], campaigns })));

    test('still waits while the fix is only a draft', () => {
      expect(groupsWith({ status: 'rejected' }, { status: 'draft' })).toMatchObject({ waiting: [1], drafts: [2], replaced: [] });
    });

    test('stops waiting once Meta has the fix, also when the fix is refused', () => {
      expect(groupsWith({ status: 'rejected' }, { status: 'pending' })).toMatchObject({ waiting: [], checking: [2], replaced: [1] });
      expect(groupsWith({ status: 'rejected' }, { status: 'rejected' })).toMatchObject({ waiting: [2], replaced: [1] });
    });

    test('an approved one can be sent until the fix is approved too', () => {
      expect(groupsWith({ status: 'approved' }, { status: 'pending' })).toMatchObject({ waiting: [1], replaced: [] });
      expect(groupsWith({ status: 'approved' }, { status: 'approved' })).toMatchObject({ waiting: [2], replaced: [1] });
    });

    test('one that was sent stays with the sent ones', () => {
      expect(groupsWith({ status: 'approved' }, { status: 'approved' }, [aSend(5, 1, { status: 'done' })])).toMatchObject({
        sent: [1],
        waiting: [2],
        replaced: [],
      });
    });
  });
});

describe('attention', () => {
  test('counts what waits for the owner', () => {
    const messages = [aMessage(1), aMessage(2, { status: 'rejected' }), aMessage(3, { status: 'pending' })];
    expect(attention(state({ messages }))).toEqual({ waiting: 2, stopped: false });
    expect(attention(state())).toEqual({ waiting: 0, stopped: false });
  });

  test('says when a send stopped halfway', () => {
    expect(attention(state({ messages: [aMessage(1)], campaigns: [aSend(5, 1, { status: 'paused' })] }))).toEqual({
      waiting: 1,
      stopped: true,
    });
  });
});

describe('nextStep', () => {
  const sendingTwo = [aSend(5, 2, { status: 'sending' })];
  const all = [aMessage(1), aMessage(2), aMessage(3, { status: 'rejected' }), aMessage(4)];

  test('a stopped send, then one under way, then one to send, then one to fix', () => {
    const step = (over: Partial<SendingState>) => {
      const next = nextStep(state(over));
      return next.kind === 'message' ? [next.message.id, next.stage] : next.kind;
    };
    expect(step({ messages: all, campaigns: [aSend(6, 4, { status: 'paused' }), ...sendingTwo] })).toEqual([4, 'stopped']);
    expect(step({ messages: all, campaigns: sendingTwo })).toEqual([2, 'sending']);
    expect(step({ messages: all })).toEqual([1, 'ready']);
    expect(step({ messages: [all[2]] })).toEqual([3, 'rejected']);
  });

  test('the first steps, until a message was approved or refused', () => {
    expect(nextStep(state())).toEqual({ kind: 'first', written: null, checking: null });
    const draft = aMessage(1, { status: 'draft' });
    const pending = aMessage(2, { status: 'pending' });
    expect(nextStep(state({ messages: [draft] }))).toEqual({ kind: 'first', written: draft, checking: null });
    expect(nextStep(state({ messages: [draft, pending] }))).toEqual({ kind: 'first', written: draft, checking: pending });
  });

  test('nothing, when everything was sent', () => {
    const campaigns = [aSend(5, 1, { status: 'done' })];
    expect(nextStep(state({ messages: [aMessage(1), aMessage(2, { status: 'pending' })], campaigns }))).toEqual({ kind: 'quiet' });
  });
});

describe('waitingFor', () => {
  const server = { dryRun: false, quiet: false, capLeft: 100 };

  test('why a send that runs is not moving, the most particular reason first', () => {
    const real = aSend(5, 1);
    const practice = aSend(5, 1, { dryRun: true });
    expect(waitingFor(real, server)).toBeNull();
    expect(waitingFor(real, { ...server, dryRun: true, quiet: true })).toBe('practice-mode');
    expect(waitingFor(practice, { ...server, quiet: true })).toBe('left-from-practice');
    expect(waitingFor(real, { ...server, quiet: true, capLeft: 0 })).toBe('quiet');
    expect(waitingFor(real, { ...server, capLeft: 0 })).toBe('cap');
  });

  test('says nothing about a send that is stopped or over', () => {
    expect(waitingFor(aSend(5, 1, { status: 'paused' }), { ...server, quiet: true })).toBeNull();
    expect(waitingFor(aSend(5, 1, { status: 'done' }), { ...server, quiet: true })).toBeNull();
  });
});

describe('sendDays', () => {
  test.each([
    [128, 200, 1],
    [200, 200, 1],
    [201, 200, 2],
    [128, 100, 2],
    [128, 0, 2],
    [600, 100, 4],
  ])('%i people with %i left today take %i days', (people, capLeft, days) => {
    expect(sendDays(people, { dailyCap: 200, capLeft })).toBe(days);
  });
});
