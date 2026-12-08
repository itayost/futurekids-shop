const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const LONG_NUMBER_PATTERN = /\d{7,}/g;
/** A WhatsApp message id is base64 that decodes to the sender's number. */
const WAMID_PATTERN = /wamid\.[A-Za-z0-9+/=_-]+/g;

/**
 * Keeps contact details out of notes and logs. Driver errors can echo bound
 * values. A Meta error code has 6 digits, so it survives.
 */
export function redact(text: string): string {
  return text
    .replace(WAMID_PATTERN, '[wamid]')
    .replace(EMAIL_PATTERN, '[email]')
    .replace(LONG_NUMBER_PATTERN, '[number]');
}

export function describeError(error: unknown): string {
  return redact(error instanceof Error ? error.message : String(error));
}
