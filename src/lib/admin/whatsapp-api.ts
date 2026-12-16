import type { RemindersPayload } from '@/lib/cart-sequence/admin-types';
import type { DraftProblem, MessageDraft } from '@/lib/wa-marketing/compose';
import { UNKNOWN_OUTCOME_NOTE } from '@/lib/wa-marketing/message-notes';
import type { CampaignsPayload, ConnectionPayload, MessagesPayload } from '@/lib/wa-marketing/types';
import { json, request, SignedOutError } from './api';
import type { Attention } from './whatsapp';

const ROOT = '/api/admin/whatsapp';
const NOT_SET_UP = 503;

const read = async <T>(path: string): Promise<T> => (await request(`${ROOT}${path}`)).json() as Promise<T>;

export const fetchAttention = () => read<Attention>('/attention');
export const fetchConnection = () => read<ConnectionPayload>('/connection');
export const fetchReminders = () => read<RemindersPayload>('/reminders');
export const fetchMessages = () => read<MessagesPayload>('/messages');

// The sends with what the server allows now, or that WhatsApp is not set up on
// the site at all.
export type Sends = CampaignsPayload | 'not-set-up';

export async function fetchSends(): Promise<Sends> {
  const response = await request(`${ROOT}/campaigns`, undefined, [NOT_SET_UP]);
  return response.status === NOT_SET_UP ? 'not-set-up' : response.json();
}

// What the server said, or null when nobody knows what became of the request:
// the line dropped, or something on the way answered in the server's place.
type Reply = { status: number; body: Record<string, unknown> } | null;

async function ask(path: string, init: RequestInit): Promise<Reply> {
  let response: Response;
  try {
    response = await fetch(`${ROOT}${path}`, init);
  } catch {
    return null;
  }
  if (response.status === 401) throw new SignedOutError();
  try {
    const body: unknown = await response.json();
    return typeof body === 'object' && body !== null ? { status: response.status, body: body as Record<string, unknown> } : null;
  } catch {
    return null;
  }
}

const isFine = ({ status }: NonNullable<Reply>) => status >= 200 && status < 300;

// The server's own words about why not. Without them nothing is known.
const refusal = ({ body }: NonNullable<Reply>) =>
  typeof body.error === 'string' ? ({ kind: 'refused', text: body.error } as const) : ({ kind: 'unclear' } as const);

export interface DraftToSave {
  // Both null for a message that was not kept yet.
  id: number | null;
  revision: number | null;
  // What the server knows this screen by.
  editor: string;
  fixesId: number | null;
  draft: MessageDraft;
  // A new picture, or the message that already holds the picture.
  picture: { file: File } | { from: number } | null;
}

export type SaveResult =
  | { kind: 'saved'; id: number; revision: number; imageUrl: string | null }
  | { kind: 'problems'; problems: DraftProblem[] }
  // It is not a draft any more, or another screen changed it.
  | { kind: 'gone' };

// Throws when it was not kept.
export async function saveDraft({ id, revision, editor, fixesId, draft, picture }: DraftToSave): Promise<SaveResult> {
  const form = new FormData();
  for (const [name, value] of Object.entries(draft)) form.set(name, value);
  form.set('id', String(id ?? ''));
  form.set('revision', String(revision ?? ''));
  form.set('editor', editor);
  form.set('fixesId', String(fixesId ?? ''));
  form.set('imageFrom', picture && 'from' in picture ? String(picture.from) : '');
  if (picture && 'file' in picture) form.set('image', picture.file);

  const response = await request(`${ROOT}/messages/drafts`, { method: 'PUT', body: form }, [400, 409]);
  if (response.status === 409) return { kind: 'gone' };
  const body = (await response.json()) as { id: number; revision: number; imageUrl: string | null; problems?: DraftProblem[] };
  if (response.ok) return { kind: 'saved', id: body.id, revision: body.revision, imageUrl: body.imageUrl };
  if (!body.problems) throw new Error('The draft was not understood');
  return { kind: 'problems', problems: body.problems };
}

export type SubmitResult =
  | { kind: 'sent' }
  | { kind: 'problems'; problems: DraftProblem[] }
  | { kind: 'refused'; text: string }
  // It is not a draft any more, or another screen changed it.
  | { kind: 'gone' }
  | { kind: 'unclear' };

// After this answer the request may have been carried out.
const SERVER_FAILED = 500;

// Sends the text of this revision, the one that is on the screen.
export async function submitDraft({ id, revision }: { id: number; revision: number }): Promise<SubmitResult> {
  const reply = await ask('/messages', json('POST', { draftId: id, revision }));
  if (!reply || reply.status === SERVER_FAILED) return { kind: 'unclear' };
  if (isFine(reply)) return { kind: 'sent' };
  if (reply.status === 409) return { kind: 'gone' };
  const { problems, metaError } = reply.body;
  if (Array.isArray(problems)) return { kind: 'problems', problems: problems as DraftProblem[] };
  if (metaError === UNKNOWN_OUTCOME_NOTE) return { kind: 'unclear' };
  return typeof metaError === 'string' ? { kind: 'refused', text: metaError } : refusal(reply);
}

// false when it cannot be deleted: it went out, is on its way, or is gone already.
export async function removeMessage(id: number): Promise<boolean> {
  return (await request(`${ROOT}/messages/${id}`, { method: 'DELETE' }, [409])).ok;
}

export type TestResult = { kind: 'sent' } | { kind: 'practised' } | { kind: 'refused'; text: string } | { kind: 'unclear' };

export async function sendTest(messageId: number, phone: string): Promise<TestResult> {
  const reply = await ask(`/messages/${messageId}/test`, json('POST', { phone }));
  if (!reply) return { kind: 'unclear' };
  if (isFine(reply) && typeof reply.body.sent === 'boolean') return { kind: reply.body.sent ? 'sent' : 'practised' };
  return refusal(reply);
}

/** How many people would get the message now. */
export const fetchAudience = async (messageId: number) =>
  (await read<{ count: number }>(`/campaigns/audience?messageId=${messageId}`)).count;

export interface SendToStart {
  messageId: number;
  // The number that was shown, and typed.
  confirmedCount: number;
  // The mode that was shown.
  dryRun: boolean;
}

export type StartResult =
  | { kind: 'started' }
  // The list changed since it was counted.
  | { kind: 'recount'; count: number }
  | { kind: 'refused'; text: string }
  | { kind: 'unclear' };

export async function startSend(send: SendToStart): Promise<StartResult> {
  const reply = await ask('/campaigns', json('POST', send));
  if (!reply || reply.status === SERVER_FAILED) return { kind: 'unclear' };
  if (isFine(reply)) return { kind: 'started' };
  return typeof reply.body.count === 'number' ? { kind: 'recount', count: reply.body.count } : refusal(reply);
}

export type SendChange = 'pause' | 'resume' | 'finish';

// An answer of 409 means it changed meanwhile: what it is now says it best.
export async function changeSend(id: number, action: SendChange): Promise<void> {
  await request(`${ROOT}/campaigns/${id}`, json('PATCH', { action }), [409]);
}
