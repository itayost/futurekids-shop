import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/email', () => ({ sendEmail: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ clientIp: () => '1.2.3.4', rateLimitAllows: vi.fn() }));

import { sendEmail } from '@/lib/email';
import { rateLimitAllows } from '@/lib/rate-limit';
import { POST } from './route';

const sendMock = vi.mocked(sendEmail);
const limitMock = vi.mocked(rateLimitAllows);

const MESSAGE = { name: 'דנה', email: 'dana@example.test', subject: 'סדנה', message: 'שלום\nאשמח לפרטים' };

function post(body: unknown) {
  return POST(
    new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

describe('POST /api/contact', () => {
  beforeEach(() => {
    sendMock.mockReset().mockResolvedValue(true);
    limitMock.mockReset().mockResolvedValue(true);
  });

  it('sends one email to the shop that is answered to the visitor', async () => {
    const res = await post(MESSAGE);

    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const sent = sendMock.mock.calls[0][0];
    expect(sent.toEmail).toBe('hello@kidcode.org.il');
    expect(sent.replyTo).toBe('dana@example.test');
    expect(sent.subject).toBe('פנייה חדשה מהאתר: סדנה');
    expect(sent.html).toContain('שלום<br>אשמח לפרטים');
  });

  it('gives the same message the same key, so that it is delivered once', async () => {
    await post(MESSAGE);
    await post({ ...MESSAGE, name: ' דנה ' });
    await post({ ...MESSAGE, message: 'הודעה אחרת' });

    const [first, again, other] = sendMock.mock.calls.map(([params]) => params.idempotencyKey);
    expect(first).toMatch(/^contact\/[0-9a-f]{64}$/);
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });

  it('escapes what the visitor typed', async () => {
    await post({ ...MESSAGE, name: '<b>x</b>', message: '<script>1</script>' });

    const { html } = sendMock.mock.calls[0][0];
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>x</b>');
  });

  it('keeps the subject on one line', async () => {
    await post({ ...MESSAGE, subject: 'א\r\nBcc: x@y.test' });

    expect(sendMock.mock.calls[0][0].subject).toBe('פנייה חדשה מהאתר: א Bcc: x@y.test');
  });

  it('answers a bot as usual and sends nothing', async () => {
    const res = await post({ ...MESSAGE, website: 'http://spam.test' });

    expect(res.status).toBe(200);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each([
    ['no name', { ...MESSAGE, name: ' ' }],
    ['no subject', { ...MESSAGE, subject: undefined }],
    ['no message', { ...MESSAGE, message: '' }],
    ['a wrong email', { ...MESSAGE, email: 'dana' }],
    ['text that is too long', { ...MESSAGE, message: 'א'.repeat(5001) }],
    ['a field that is not text', { ...MESSAGE, name: 5 }],
    ['a body that is not an object', null],
    ['a body that is not JSON', '{'],
  ])('refuses %s', async (_, body) => {
    const res = await post(body);

    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('refuses too many messages from one visitor', async () => {
    limitMock.mockResolvedValue(false);

    expect((await post(MESSAGE)).status).toBe(429);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('says so when the email did not go out', async () => {
    sendMock.mockResolvedValue(false);

    const res = await post(MESSAGE);
    expect(res.status).toBe(502);
    expect((await res.json()).success).toBe(false);
  });
});
