import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const events = vi.hoisted(() => ({ handle: vi.fn() }));
vi.mock('@/lib/email-campaigns/events', () => ({ handleResendEvent: events.handle }));

import { POST } from './route';

const KEY = Buffer.from('route-test-secret-0123456789abcd');
const SECRET = `whsec_${KEY.toString('base64')}`;

function signed(body: string, over: { id?: string; timestamp?: string; signature?: string | null } = {}): NextRequest {
  const id = over.id ?? 'msg_1';
  const timestamp = over.timestamp ?? String(Math.floor(Date.now() / 1000));
  const good = `v1,${createHmac('sha256', KEY).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
  const headers = new Headers({ 'svix-id': id, 'svix-timestamp': timestamp });
  const signature = over.signature === undefined ? good : over.signature;
  if (signature !== null) headers.set('svix-signature', signature);
  return new Request('http://localhost/api/webhooks/resend', { method: 'POST', body, headers }) as NextRequest;
}

describe('POST /api/webhooks/resend', () => {
  beforeEach(() => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', SECRET);
    events.handle.mockReset();
    events.handle.mockResolvedValue('ignored');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('answers 401 to a bad signature and 200 to an event it ignores', async () => {
    const body = JSON.stringify({ type: 'email.delivered' });
    expect((await POST(signed(body, { signature: 'v1,AAAA' }))).status).toBe(401);
    expect((await POST(signed(body, { signature: null }))).status).toBe(401);
    expect(events.handle).not.toHaveBeenCalled();

    const ok = await POST(signed(body));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(events.handle).toHaveBeenCalledWith({ type: 'email.delivered' });
  });

  it('answers 503 when the secret is not set, and 400 for a signed body that is not JSON', async () => {
    const body = 'not json';
    expect((await POST(signed(body))).status).toBe(400);
    vi.stubEnv('RESEND_WEBHOOK_SECRET', '');
    expect((await POST(signed(body))).status).toBe(503);
  });

  it('answers 500 when storing fails, so Resend tries again, without an address in the log', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    events.handle.mockRejectedValue(new Error('db down for dana@x.test'));
    const res = await POST(signed(JSON.stringify({ type: 'email.bounced' })));
    expect(res.status).toBe(500);
    expect(JSON.stringify(spy.mock.calls)).not.toContain('dana@x.test');
  });
});
