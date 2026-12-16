import type { EmailAttention, EmailPayload, EmailsPayload } from '@/lib/email-campaigns/admin-types';
import type { Audience, EmailProblem } from '@/lib/email-campaigns/types';
import { json, request, SignedOutError } from './api';

const ROOT = '/api/admin/emails';

const read = async <T>(path: string): Promise<T> => (await request(`${ROOT}${path}`)).json() as Promise<T>;

export const fetchEmails = () => read<EmailsPayload>('');
export const fetchEmail = (id: number) => read<EmailPayload>(`/${id}`);
export const fetchEmailAttention = () => read<EmailAttention>('/attention');

// The server's own words about why not, or nothing known about what became of
// the request: the line dropped, or something answered in the server's place.
// `status` only where a caller must tell one refusal from another.
export type Refused = { kind: 'refused'; text: string; status?: number };
export type Unclear = { kind: 'unclear' };
export type Outcome<T> = T | Refused | Unclear;

const SERVER_FAILED = 500;
const NO_CONTENT = 204;

async function ask<T extends object>(path: string, init: RequestInit, withStatus = false): Promise<Outcome<T>> {
  let response: Response;
  try {
    response = await fetch(`${ROOT}${path}`, init);
  } catch {
    return { kind: 'unclear' };
  }
  if (response.status === 401) throw new SignedOutError();
  if (response.status >= SERVER_FAILED) return { kind: 'unclear' };

  // Only a delete answers without a body (204). Every other route answers a JSON
  // object, so anything else that says 200 is a proxy or a login page in the
  // server's place, and nothing is known about what became of the request.
  let body: unknown = {};
  if (response.status !== NO_CONTENT) {
    try {
      body = await response.json();
    } catch {
      return { kind: 'unclear' };
    }
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { kind: 'unclear' };
  const fields = body as Record<string, unknown>;
  if (response.ok) return fields as T;
  // The people counted differ from the number that was confirmed: the body is
  // the answer.
  if (typeof fields.count === 'number') return fields as T;
  if (typeof fields.error !== 'string') return { kind: 'unclear' };
  return withStatus ? { kind: 'refused', text: fields.error, status: response.status } : { kind: 'refused', text: fields.error };
}

// The words are kept even when the picture was not: then the problem comes with
// the answer.
export interface SavedDraft {
  id: number;
  revision: number;
  imageProblem?: EmailProblem;
}
export const postDraft = (form: FormData) => ask<SavedDraft>('/drafts', { method: 'POST', body: form }, true);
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
