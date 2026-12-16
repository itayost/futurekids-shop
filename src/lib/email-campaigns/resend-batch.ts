// One call to Resend's batch endpoint, sorted into a small set of outcomes.
//
// Resend's answers, checked with Context7 (/websites/resend) on 2026-12-16:
// - POST https://api.resend.com/emails/batch takes an array of email objects
//   and answers 200 with { "data": [{ "id": "..." }, ...] }, one id per email.
//   https://resend.com/docs/api-reference/emails/send-batch-emails
// - Idempotency-Key: unique per request, at most 256 characters, expires after
//   24 hours. A failed request is not stored, so it may be retried with the
//   same key; reusing a key with a different body, or while the first request
//   is still running, answers 409.
//   https://resend.com/docs/dashboard/emails/idempotency-keys.md
// - Quota: 429 with name daily_quota_exceeded (Free plan, UTC day) or
//   monthly_quota_exceeded; any other 429 is a rate limit.
//   https://resend.com/docs/api-reference/rate-limit
// - Validation: 422 with name validation_error. A bad API key is answered 401.
//   https://resend.com/docs/api-reference/errors
// The docs show errors as { name, message }; the code also accepts the same
// object nested under an "error" key.

import { describeError, redact } from '@/lib/cart-sequence/redact';
import { sanitizeDisplayName } from '@/lib/email';

const RESEND_BATCH_URL = 'https://api.resend.com/emails/batch';
/** A call to Resend gives up after this long; the drain plans its last start around it. */
export const REQUEST_TIMEOUT_MS = 20_000;
const MAX_MESSAGE_LENGTH = 300;

export interface OutgoingEmail {
  to: string;
  toName: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
  campaignId: number;
}

export type BatchResult =
  | { kind: 'sent'; ids: string[] }
  | { kind: 'invalid'; message: string }
  | { kind: 'rate-limited' }
  | { kind: 'quota'; period: 'daily' | 'monthly' }
  | { kind: 'auth' }
  | { kind: 'not-configured' }
  | { kind: 'unknown'; message: string };

export interface SendBatchOptions {
  idempotencyKey: string;
  fetchFn?: typeof fetch;
  env?: Record<string, string | undefined>;
}

interface ErrorBody {
  name?: string;
  message?: string;
}

function toField(email: OutgoingEmail): string {
  const name = sanitizeDisplayName(email.toName);
  return name ? `${name} <${email.to}>` : email.to;
}

function oneLine(subject: string): string {
  return subject.replace(/[\r\n\t]+/g, ' ');
}

function toPayload(email: OutgoingEmail, from: string) {
  return {
    from,
    to: [toField(email)],
    subject: oneLine(email.subject),
    html: email.html,
    text: email.text,
    headers: email.headers,
    tags: [{ name: 'campaign', value: String(email.campaignId) }],
  };
}

function safeMessage(text: string): string {
  return redact(text).slice(0, MAX_MESSAGE_LENGTH);
}

function readError(body: unknown): ErrorBody {
  if (typeof body !== 'object' || body === null) return {};
  const record = body as Record<string, unknown>;
  const source =
    typeof record.error === 'object' && record.error !== null ? (record.error as Record<string, unknown>) : record;
  return {
    name: typeof source.name === 'string' ? source.name : undefined,
    message: typeof source.message === 'string' ? source.message : undefined,
  };
}

function readIds(body: unknown): string[] | null {
  if (typeof body !== 'object' || body === null) return null;
  const data = (body as { data?: unknown }).data;
  if (!Array.isArray(data)) return null;
  const ids = data.map((item) => (item as { id?: unknown } | null)?.id);
  return ids.every((id): id is string => typeof id === 'string') ? ids : null;
}

function sortFailure(status: number, body: unknown): BatchResult {
  const { name, message } = readError(body);
  if (status === 429) {
    if (name === 'daily_quota_exceeded') return { kind: 'quota', period: 'daily' };
    if (name === 'monthly_quota_exceeded') return { kind: 'quota', period: 'monthly' };
    return { kind: 'rate-limited' };
  }
  // Every 403 is account-level (unverified domain, testing-only key): pause, never retry per recipient.
  if (status === 401 || status === 403) return { kind: 'auth' };
  if (status === 400 || status === 422) {
    return { kind: 'invalid', message: safeMessage(message ?? name ?? `status ${status}`) };
  }
  return { kind: 'unknown', message: safeMessage(`status ${status}${message ? `: ${message}` : ''}`) };
}

export async function sendBatch(emails: OutgoingEmail[], options: SendBatchOptions): Promise<BatchResult> {
  const env = options.env ?? process.env;
  const apiKey = env.RESEND_API_KEY;
  const fromEmail = env.EMAIL_FROM;
  if (!apiKey || !fromEmail) return { kind: 'not-configured' };

  const fromName = sanitizeDisplayName(env.EMAIL_FROM_NAME || 'KidCode') || 'KidCode';
  const from = `${fromName} <${fromEmail}>`;
  const doFetch = options.fetchFn ?? fetch;

  let response: Response;
  try {
    response = await doFetch(RESEND_BATCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'Idempotency-Key': options.idempotencyKey,
      },
      body: JSON.stringify(emails.map((email) => toPayload(email, from))),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    return { kind: 'unknown', message: safeMessage(describeError(error)) };
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) return sortFailure(response.status, body);

  const ids = readIds(body);
  if (!ids || ids.length !== emails.length) {
    return { kind: 'unknown', message: 'Resend answered 200 but the ids do not match the emails sent' };
  }
  return { kind: 'sent', ids };
}
