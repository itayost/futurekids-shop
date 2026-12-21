import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendEmail } from './email';

const fetchMock = vi.fn();

function sentRequest() {
  const [, init] = fetchMock.mock.calls[0];
  return { headers: init.headers as Record<string, string>, body: JSON.parse(init.body) };
}

describe('sendEmail', () => {
  beforeEach(() => {
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    vi.stubEnv('EMAIL_FROM', 'shop@example.test');
    fetchMock.mockReset().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('passes the reply address and the idempotency key to Resend', async () => {
    const ok = await sendEmail({
      toEmail: 'a@b.test',
      subject: 's',
      html: 'h',
      replyTo: 'dana@example.test',
      idempotencyKey: 'contact/abc',
    });

    expect(ok).toBe(true);
    expect(sentRequest().body.reply_to).toBe('dana@example.test');
    expect(sentRequest().headers['Idempotency-Key']).toBe('contact/abc');
  });

  it('leaves both out when they are not given', async () => {
    await sendEmail({ toEmail: 'a@b.test', subject: 's', html: 'h' });

    expect(sentRequest().body).not.toHaveProperty('reply_to');
    expect(sentRequest().headers).not.toHaveProperty('Idempotency-Key');
  });
});
