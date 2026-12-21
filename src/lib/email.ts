// Server-only email sending via Resend's REST API (native fetch, no SDK -
// the repo keeps runtime dependencies minimal). Fail-soft like meta-capi.ts:
// never throws, logs without PII, returns false on any failure - so email can
// never break a user-facing flow.

import { createHash } from 'node:crypto';

const RESEND_URL = 'https://api.resend.com/emails';
const REQUEST_TIMEOUT_MS = 10_000;

// Resend rejects the whole request when a "Name <email>" entry contains
// address-syntax characters, so strip them from user-supplied display names
// rather than losing the email.
export function sanitizeDisplayName(name: string): string {
  return name
    .replace(/[<>"',;:\\\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// An identical email asked for again within 24 hours is delivered once: the
// idempotency key is a hash of the request, so a retry after an answer that was
// lost or came too late never puts a second copy in an inbox.
export async function sendEmail(params: {
  toEmail: string;
  toName?: string;
  subject: string;
  html: string;
  unsubscribeUrl?: string;
  replyTo?: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.EMAIL_FROM;
  if (!apiKey || !fromEmail) {
    console.error('Email: missing RESEND_API_KEY or EMAIL_FROM');
    return false;
  }

  const fromName = process.env.EMAIL_FROM_NAME || 'KidCode';
  const toName = params.toName ? sanitizeDisplayName(params.toName) : '';

  const payload: Record<string, unknown> = {
    from: `${fromName} <${fromEmail}>`,
    to: [toName ? `${toName} <${params.toEmail}>` : params.toEmail],
    subject: params.subject,
    html: params.html,
    reply_to: params.replyTo,
  };
  if (params.unsubscribeUrl) {
    payload.headers = {
      'List-Unsubscribe': `<${params.unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    };
  }

  const body = JSON.stringify(payload);
  try {
    const response = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'Idempotency-Key': createHash('sha256').update(body).digest('hex'),
      },
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      console.error(`Email: send failed with status ${response.status}: ${detail}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Email: send request error:', error);
    return false;
  }
}
