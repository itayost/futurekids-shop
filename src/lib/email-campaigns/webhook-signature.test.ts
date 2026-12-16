import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyWebhookSignature } from './webhook-signature';

const SECRET_BYTES = Buffer.from('test-secret-bytes-0123456789abcd');
const SECRET = `whsec_${SECRET_BYTES.toString('base64')}`;
const NOW = new Date('2026-12-16T12:00:00Z');
const ID = 'msg_1';
const BODY = '{"type":"email.bounced"}';

const sign = (id: string, timestamp: string, body: string, key = SECRET_BYTES) =>
  `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
const stamp = (d: Date) => String(Math.floor(d.getTime() / 1000));

const input = (over: Partial<Parameters<typeof verifyWebhookSignature>[0]> = {}) => {
  const timestamp = stamp(NOW);
  return { secret: SECRET, id: ID, timestamp, signatures: sign(ID, timestamp, BODY), body: BODY, now: NOW, ...over };
};

describe('verifyWebhookSignature', () => {
  it('accepts a body signed with the secret', () => {
    expect(verifyWebhookSignature(input())).toBe(true);
  });

  it('rejects a changed body, another secret, and a timestamp more than 5 minutes off', () => {
    expect(verifyWebhookSignature(input({ body: BODY + ' ' }))).toBe(false);
    expect(verifyWebhookSignature(input({ secret: `whsec_${Buffer.from('another-secret').toString('base64')}` }))).toBe(false);
    const old = stamp(new Date(NOW.getTime() - 5 * 60_000 - 2000));
    expect(verifyWebhookSignature(input({ timestamp: old, signatures: sign(ID, old, BODY) }))).toBe(false);
    const future = stamp(new Date(NOW.getTime() + 5 * 60_000 + 2000));
    expect(verifyWebhookSignature(input({ timestamp: future, signatures: sign(ID, future, BODY) }))).toBe(false);
    const ok = stamp(new Date(NOW.getTime() - 4 * 60_000));
    expect(verifyWebhookSignature(input({ timestamp: ok, signatures: sign(ID, ok, BODY) }))).toBe(true);
  });

  it('accepts when any one of several signatures matches', () => {
    const ts = stamp(NOW);
    const wrong = sign(ID, ts, 'other');
    expect(verifyWebhookSignature(input({ signatures: `${wrong} v1,short ${sign(ID, ts, BODY)}` }))).toBe(true);
    expect(verifyWebhookSignature(input({ signatures: `${wrong} v1,short` }))).toBe(false);
  });

  it('answers false, never throws, on malformed input', () => {
    expect(verifyWebhookSignature(input({ signatures: '' }))).toBe(false);
    expect(verifyWebhookSignature(input({ signatures: 'garbage' }))).toBe(false);
    expect(verifyWebhookSignature(input({ timestamp: 'abc' }))).toBe(false);
    expect(verifyWebhookSignature(input({ secret: '' }))).toBe(false);
    expect(verifyWebhookSignature(input({ secret: 'whsec_' }))).toBe(false);
  });
});
