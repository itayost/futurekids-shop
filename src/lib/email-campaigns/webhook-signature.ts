import { createHmac, timingSafeEqual } from 'node:crypto';

// Confirmed with the Resend docs (resend.com/docs/webhooks/verify-webhooks-requests): Resend
// signs webhooks with Svix, using the headers svix-id, svix-timestamp and svix-signature, and
// verification needs the raw request body.
// Assumed from the Svix standard, not spelled out in the docs seen: the signed content is
// `<id>.<timestamp>.<raw body>`; the secret is `whsec_<base64>` and the HMAC key is the
// base64-decoded part; the signature header is a space separated list of `v1,<base64>`;
// the tolerance is 5 minutes.

const SECRET_PREFIX = 'whsec_';
const TOLERANCE_SECONDS = 5 * 60;

export interface WebhookSignatureInput {
  secret: string;
  id: string;
  timestamp: string;
  signatures: string;
  body: string;
  now: Date;
}

function signingKey(secret: string): Buffer | null {
  const raw = secret.startsWith(SECRET_PREFIX) ? secret.slice(SECRET_PREFIX.length) : secret;
  const key = Buffer.from(raw, 'base64');
  return key.length > 0 ? key : null;
}

function matches(expected: Buffer, candidate: string): boolean {
  const actual = Buffer.from(candidate, 'base64');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** True when one signature in the header matches the body. Never throws. */
export function verifyWebhookSignature(input: WebhookSignatureInput): boolean {
  try {
    const { secret, id, timestamp, signatures, body, now } = input;
    if (!id || !signatures || !/^\d+$/.test(timestamp)) return false;
    if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;

    const key = signingKey(secret);
    if (!key) return false;
    const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();

    let ok = false;
    for (const entry of signatures.split(' ')) {
      const [version, value] = entry.split(',');
      // Every entry is compared, so the time does not tell which one matched.
      if (version === 'v1' && value && matches(expected, value)) ok = true;
    }
    return ok;
  } catch {
    return false;
  }
}
