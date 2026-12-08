import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyMetaSignature } from './signature';

const SECRET = 'a-very-long-app-secret';
const BODY = '{"object":"whatsapp_business_account","entry":[]}';

function sign(body: string, secret = SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

describe('verifyMetaSignature', () => {
  it('accepts a correctly signed body', () => {
    expect(verifyMetaSignature(BODY, sign(BODY), SECRET)).toBe(true);
  });

  it('rejects a tampered body', () => {
    expect(verifyMetaSignature(`${BODY} `, sign(BODY), SECRET)).toBe(false);
  });

  it('rejects a signature made with a different secret', () => {
    expect(verifyMetaSignature(BODY, sign(BODY, 'another-very-long-secret'), SECRET)).toBe(false);
  });

  it('rejects a missing header', () => {
    expect(verifyMetaSignature(BODY, null, SECRET)).toBe(false);
    expect(verifyMetaSignature(BODY, undefined, SECRET)).toBe(false);
    expect(verifyMetaSignature(BODY, '', SECRET)).toBe(false);
  });

  it('rejects a header without the sha256 prefix', () => {
    expect(verifyMetaSignature(BODY, sign(BODY).slice('sha256='.length), SECRET)).toBe(false);
  });

  it('rejects a malformed hex digest without throwing', () => {
    expect(verifyMetaSignature(BODY, 'sha256=zzzz', SECRET)).toBe(false);
  });

  it('rejects a digest of the wrong length', () => {
    expect(verifyMetaSignature(BODY, sign(BODY).slice(0, -2), SECRET)).toBe(false);
  });

  it('rejects everything when the app secret is empty', () => {
    expect(verifyMetaSignature(BODY, sign(BODY, ''), '')).toBe(false);
  });
});
