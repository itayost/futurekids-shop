import { hasUnknownOutcome, type CampaignRow, type CampaignsPayload, type MarketingMessage } from '@/lib/wa-marketing/types';

/** What the screens know about messages and their sends. Both lists are newest first. */
export interface SendingState {
  messages: MarketingMessage[];
  campaigns: CampaignRow[];
  /** The site practises: nothing reaches customers. */
  dryRun: boolean;
}

/** Where a message stands, for the owner. */
export type Stage =
  | 'draft'
  // It was on its way to Meta and nobody knows if it arrived.
  | 'unclear'
  | 'checking'
  | 'rejected'
  // Meta took it out of use before it was sent.
  | 'unavailable'
  // Approved, so it can be tested and sent.
  | 'ready'
  | 'sending'
  | 'stopped'
  | 'sent';

type Sends = Pick<SendingState, 'campaigns' | 'dryRun'>;

// Once the site sends for real, what was only practised was not sent.
const sendsOf = (messageId: number, { campaigns, dryRun }: Sends) =>
  campaigns.filter((send) => send.messageId === messageId && (dryRun || !send.dryRun));

/** The send a message's page is about: one that is open, or else the last one. */
export function currentSend(messageId: number, state: Sends): CampaignRow | null {
  const sends = sendsOf(messageId, state);
  const open = sends.filter(({ status }) => status !== 'done');
  return open.find(({ dryRun }) => !dryRun) ?? open[0] ?? sends[0] ?? null;
}

const STAGE_OF_SEND = { sending: 'sending', paused: 'stopped', done: 'sent' } as const;
const STAGE_OF_STATUS = {
  draft: 'draft',
  pending: 'checking',
  rejected: 'rejected',
  unavailable: 'unavailable',
  approved: 'ready',
} as const;

export function stageOf(message: MarketingMessage, state: Sends): Stage {
  const send = currentSend(message.id, state);
  if (send) return STAGE_OF_SEND[send.status];
  return hasUnknownOutcome(message) ? 'unclear' : STAGE_OF_STATUS[message.status];
}

/** People who got the message, in all its real sends together. */
export const reachedBy = (messageId: number, { campaigns }: Sends): number =>
  campaigns
    .filter((send) => send.messageId === messageId && !send.dryRun)
    .reduce((sum, { counts }) => sum + counts.sent, 0);

// An approved message stays useful until its fix is approved too.
const isReplaced = (message: MarketingMessage, messages: MarketingMessage[]) =>
  messages.some(
    ({ fixesId, status }) =>
      fixesId === message.id && status !== 'draft' && (message.status !== 'approved' || status === 'approved')
  );

/** The newest message that was written in place of this one. */
export const fixOf = ({ id }: MarketingMessage, messages: MarketingMessage[]): MarketingMessage | null =>
  messages.find(({ fixesId }) => fixesId === id) ?? null;

export type Group = 'sending' | 'waiting' | 'checking' | 'drafts' | 'sent' | 'replaced';

const GROUP_OF: Record<Stage, Group> = {
  sending: 'sending',
  stopped: 'waiting',
  ready: 'waiting',
  rejected: 'waiting',
  unavailable: 'waiting',
  checking: 'checking',
  unclear: 'checking',
  draft: 'drafts',
  sent: 'sent',
};

const GROUPS: Group[] = ['sending', 'waiting', 'checking', 'drafts', 'sent', 'replaced'];

/** The messages by whose turn it is. */
export function groupMessages(state: SendingState): Record<Group, MarketingMessage[]> {
  const placed = state.messages.map((message) => {
    const send = currentSend(message.id, state);
    const stage = stageOf(message, state);
    const group = !send && isReplaced(message, state.messages) ? 'replaced' : GROUP_OF[stage];
    return { message, group, isStopped: stage === 'stopped', sentAt: send?.createdAt ?? '' };
  });

  // What was stopped halfway is the most urgent; the last one sent comes first.
  const inOrder = placed.sort(
    (a, b) => Number(b.isStopped) - Number(a.isStopped) || b.sentAt.localeCompare(a.sentAt)
  );
  const inGroup = (group: Group) => inOrder.filter((one) => one.group === group).map(({ message }) => message);
  return Object.fromEntries(GROUPS.map((group) => [group, inGroup(group)])) as Record<Group, MarketingMessage[]>;
}

/** What the number on the menu says. */
export interface Attention {
  /** Messages that wait for the owner. */
  waiting: number;
  /** One of them is a send that stopped halfway. */
  stopped: boolean;
}

export function attention(state: SendingState): Attention {
  const { waiting } = groupMessages(state);
  return { waiting: waiting.length, stopped: waiting.some((message) => stageOf(message, state) === 'stopped') };
}

/** The one thing the first screen puts in front of the owner. */
export type NextStep =
  | { kind: 'message'; message: MarketingMessage; stage: Stage }
  // Nothing was ever sent, and nothing waits: how the first one is sent.
  | { kind: 'first'; written: MarketingMessage | null; checking: MarketingMessage | null }
  | { kind: 'quiet' };

const URGENCY: Stage[] = ['stopped', 'sending', 'ready', 'rejected', 'unavailable'];

export function nextStep(state: SendingState): NextStep {
  const groups = groupMessages(state);
  const open = [...groups.waiting, ...groups.sending].map((message) => ({ message, stage: stageOf(message, state) }));
  for (const stage of URGENCY) {
    const found = open.find((one) => one.stage === stage);
    if (found) return { kind: 'message', ...found };
  }
  if (groups.sent.length > 0) return { kind: 'quiet' };
  return { kind: 'first', written: groups.drafts[0] ?? null, checking: groups.checking[0] ?? null };
}

/** Why a send that is running does not move now. */
export type Waiting = 'practice-mode' | 'quiet' | 'cap';

export function waitingFor(
  send: CampaignRow,
  { dryRun, quiet, capLeft }: Pick<CampaignsPayload, 'dryRun' | 'quiet' | 'capLeft'>
): Waiting | null {
  if (send.status !== 'sending') return null;
  if (!send.dryRun && dryRun) return 'practice-mode';
  if (quiet) return 'quiet';
  return capLeft === 0 ? 'cap' : null;
}

/** Over how many days a send to this many people spreads, by what is allowed in a day. */
export function sendDays(people: number, { dailyCap, capLeft }: Pick<CampaignsPayload, 'dailyCap' | 'capLeft'>): number {
  const later = Math.max(0, people - capLeft);
  return 1 + Math.ceil(later / dailyCap);
}
