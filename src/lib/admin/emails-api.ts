import type { EmailAttention, EmailPayload, EmailsPayload } from '@/lib/email-campaigns/admin-types';
import type { Audience } from '@/lib/email-campaigns/types';
import { json, request, SignedOutError } from './api';

const ROOT = '/api/admin/emails';

const read = async <T>(path: string): Promise<T> => (await request(`${ROOT}${path}`)).json() as Promise<T>;

export const fetchEmails = () => read<EmailsPayload>('');
export const fetchEmail = (id: number) => read<EmailPayload>(`/${id}`);
export const fetchEmailAttention = () => read<EmailAttention>('/attention');

// The server's own words about why not, or nothing known about what became of
// the request: the line dropped, or something answered in the server's place.
export type Refused = { kind: 'refused'; text: string };
export type Unclear = { kind: 'unclear' };
export type Outcome<T> = T | Refused | Unclear;

const SERVER_FAILED = 500;
const NO_CONTENT = 204;

async function ask<T extends object>(path: string, init: RequestInit): Promise<Outcome<T>> {
  let response: Response;
  try {
    response = await fetch(`${ROOT}${path}`, init);
  } catch {
    return { kind: 'unclear' };
  }
  if (response.status === 401) throw new SignedOutError();
  if (response.status >= SERVER_FAILED) return { kind: 'unclear' };

  // The status says it worked: an answer without a body, or not JSON, is a
  // success with nothing in it (a delete answers 204).
  const isEmptySuccess = response.status === NO_CONTENT;
  let body: unknown;
  try {
    body = isEmptySuccess ? {} : await response.json();
  } catch {
    if (response.ok) return {} as T;
    return { kind: 'unclear' };
  }
  if (typeof body !== 'object' || body === null) return response.ok ? ({} as T) : { kind: 'unclear' };
  const fields = body as Record<string, unknown>;
  if (response.ok) return fields as T;
  // The people counted differ from the number that was confirmed: the body is
  // the answer.
  if (typeof fields.count === 'number') return fields as T;
  return typeof fields.error === 'string' ? { kind: 'refused', text: fields.error } : { kind: 'unclear' };
}

export const postDraft = (form: FormData) => ask<{ id: number; revision: number }>('/drafts', { method: 'POST', body: form });
export const removeDraft = (id: number) => ask<object>(`/${id}`, { method: 'DELETE' });
export const postCopy = (id: number, editor: string) => ask<{ id: number }>(`/${id}/copy`, json('POST', { editor }));

export interface TestToSend {
  to: string;
  revision: number;
}
export const postTest = (id: number, body: TestToSend) =>
  ask<{ sentAt: string; tested: boolean }>(`/${id}/test`, json('POST', body));

export interface SendToStart {
  audience: Audience;
  // The number that was shown, and confirmed.
  confirmedCount: number;
  revision: number;
  // The mode that was shown.
  dryRun: boolean;
}
// A body with `count` says the list changed since it was counted.
export const postSend = (id: number, body: SendToStart) => ask<{ ok: true } | { count: number }>(`/${id}/send`, json('POST', body));

export const postStop = (id: number) => ask<{ cancelled: number }>(`/${id}/stop`, { method: 'POST' });
export const postResume = (id: number) => ask<{ ok: true }>(`/${id}/resume`, { method: 'POST' });
