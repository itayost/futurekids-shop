import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendEmail } from './email';

const fetchMock = vi.fn();

const EMAIL = { toEmail: 'a@b.test', subject: 's', html: 'h' };

function sentRequest(call: number) {
  const [, init] = fetchMock.mock.calls[call];
  return { headers: init.headers as Record<string, string>, body: JSON.parse(init.body) };
}

describe('sendEmail', () => {
  beforeEach(() => {
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    vi.stubEnv('EMAIL_FROM', 'shop@example.test');
    fetchMock.mockReset().mockImplementation(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('passes the reply address to Resend, and leaves it out when there is none', async () => {
    await sendEmail({ ...EMAIL, replyTo: 'dana@example.test' });
    await sendEmail(EMAIL);

    expect(sentRequest(0).body.reply_to).toBe('dana@example.test');
    expect(sentRequest(1).body).not.toHaveProperty('reply_to');
  });

  it('gives the same email the same key, so that Resend delivers it once', async () => {
    await sendEmail(EMAIL);
    await sendEmail({ ...EMAIL });
    await sendEmail({ ...EMAIL, html: 'other' });

    const [first, again, other] = [0, 1, 2].map((i) => sentRequest(i).headers['Idempotency-Key']);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });

  it('gives up on a Resend that does not answer', async () => {
    const limit = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementation((_url, init) => new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    }));

    const sending = sendEmail(EMAIL);
    limit.abort(new DOMException('timed out', 'TimeoutError'));

    expect(await sending).toBe(false);
    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
    timeoutSpy.mockRestore();
    errorSpy.mockRestore();
  });
});
