import { createHash } from 'node:crypto';

const REF_LENGTH = 12;

/**
 * A short, stable stand-in for a WhatsApp message id in logs. The id itself is
 * base64 that decodes to the sender's phone number, so it is never logged.
 */
export function wamidRef(wamid: string): string {
  return createHash('sha256').update(wamid).digest('hex').slice(0, REF_LENGTH);
}
