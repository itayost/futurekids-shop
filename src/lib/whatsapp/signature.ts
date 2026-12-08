import { createHmac, timingSafeEqual } from 'node:crypto';

const PREFIX = 'sha256=';
const HEX_DIGEST = /^[0-9a-f]+$/i;

/**
 * Meta signs the raw request body. The route must therefore read
 * request.text() and parse afterwards; calling request.json() first loses the
 * exact bytes and every signature check will fail.
 *
 * Returns false, never throws, for a missing, unprefixed, non-hex or
 * wrong-length header, and when no app secret is configured.
 */
export function verifyMetaSignature(
  rawBody: string,
  header: string | null | undefined,
  appSecret: string,
): boolean {
  if (!appSecret) return false;
  if (!header || !header.startsWith(PREFIX)) return false;

  const hex = header.slice(PREFIX.length);
  if (!HEX_DIGEST.test(hex) || hex.length % 2 !== 0) return false;

  const provided = Buffer.from(hex, 'hex');
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();

  if (provided.length !== expected.length) return false;

  return timingSafeEqual(provided, expected);
}
