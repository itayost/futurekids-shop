import { describe, expect, it, vi } from 'vitest';
import { WhatsAppClient, WhatsAppSendError, sanitizeTemplateParameter } from './client';
import { staticToken } from './token';

const PHONE = '+972541234567';
const TOKEN = 'wa-token';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeClient(fetchImpl: typeof fetch) {
  return new WhatsAppClient({ phoneNumberId: '1234567890', accessToken: staticToken(TOKEN), fetchImpl });
}

function sentBody(fetchImpl: ReturnType<typeof vi.fn>) {
  return JSON.parse(fetchImpl.mock.calls[0][1].body);
}

describe('sanitizeTemplateParameter', () => {
  it('collapses a run of four spaces', () => {
    expect(sanitizeTemplateParameter('a    b')).toBe('a b');
  });

  it('replaces newlines with a single space', () => {
    expect(sanitizeTemplateParameter('line one\nline two')).toBe('line one line two');
  });

  it('replaces tabs', () => {
    expect(sanitizeTemplateParameter('a\tb')).toBe('a b');
  });

  it('trims leading and trailing whitespace', () => {
    expect(sanitizeTemplateParameter('  padded  ')).toBe('padded');
  });

  it('leaves a clean string untouched', () => {
    expect(sanitizeTemplateParameter('already clean')).toBe('already clean');
  });
});

describe('WhatsAppClient.sendTemplate', () => {
  it('posts a template with one body parameter and returns the message id', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid.CART' }] }));

    const id = await makeClient(fetchImpl).sendTemplate({
      to: PHONE,
      templateName: 'cart_step1',
      language: 'he',
      bodyParameters: ['דנה'],
    });

    expect(id).toBe('wamid.CART');

    const [url, init] = fetchImpl.mock.calls[0];
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(url).toBe('https://graph.facebook.com/v23.0/1234567890/messages');
    expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(sentBody(fetchImpl)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: PHONE,
      type: 'template',
      template: {
        name: 'cart_step1',
        language: { code: 'he' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: 'דנה' }] }],
      },
    });
  });

  it('sanitises parameters that contain newlines or space runs', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid.X' }] }));

    await makeClient(fetchImpl).sendTemplate({
      to: PHONE,
      templateName: 'tpl',
      language: 'he',
      bodyParameters: ['a\n\nb    c'],
    });

    expect(sentBody(fetchImpl).template.components[0].parameters[0].text).toBe('a b c');
  });

  it('omits the components block when there are no parameters', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid.Y' }] }));

    await makeClient(fetchImpl).sendTemplate({
      to: PHONE,
      templateName: 'tpl',
      language: 'he',
      bodyParameters: [],
    });

    expect(sentBody(fetchImpl).template.components).toBeUndefined();
  });

  it('adds the URL button suffix as button 0', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid.B' }] }));

    await makeClient(fetchImpl).sendTemplate({
      to: PHONE,
      templateName: 't',
      language: 'he',
      bodyParameters: ['דנה'],
      urlButtonSuffix: 'tok123',
    });

    const { components } = sentBody(fetchImpl).template;
    expect(components).toContainEqual({
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: 'tok123' }],
    });
    expect(components.map((c: { type: string }) => c.type)).toEqual(['body', 'button']);
  });

  it('omits the button component when no suffix is given', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid.B' }] }));

    await makeClient(fetchImpl).sendTemplate({
      to: PHONE,
      templateName: 't',
      language: 'he',
      bodyParameters: ['x'],
    });

    expect(sentBody(fetchImpl).template.components.map((c: { type: string }) => c.type)).toEqual([
      'body',
    ]);
  });
});

describe('WhatsAppClient.sendTemplate image header', () => {
  it('puts the image header before the body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid.H' }] }));
    const link = 'https://example.com/pic.jpg';

    await makeClient(fetchImpl).sendTemplate({
      to: PHONE,
      templateName: 't',
      language: 'he',
      bodyParameters: ['דנה'],
      headerImageUrl: link,
    });

    const { components } = sentBody(fetchImpl).template;
    expect(components[0]).toEqual({ type: 'header', parameters: [{ type: 'image', image: { link } }] });
    expect(components.map((c: { type: string }) => c.type)).toEqual(['header', 'body']);
  });
});

describe('WhatsAppClient.sendText', () => {
  it('posts a free-form text message', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid.T' }] }));

    const id = await makeClient(fetchImpl).sendText({ to: PHONE, body: 'הוסרת מרשימת הדיוור' });

    expect(id).toBe('wamid.T');
    expect(sentBody(fetchImpl)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: PHONE,
      type: 'text',
      text: { body: 'הוסרת מרשימת הדיוור' },
    });
  });
});

describe('WhatsAppClient errors', () => {
  it('throws WhatsAppSendError carrying the Graph error code', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: 131047, message: 'Re-engagement message' } }, 400));

    const error = await makeClient(fetchImpl)
      .sendText({ to: PHONE, body: 'x' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(WhatsAppSendError);
    expect((error as WhatsAppSendError).code).toBe(131047);
    expect((error as WhatsAppSendError).message).toMatch(/131047.*Re-engagement/);
  });

  it('throws WhatsAppSendError with a null code when a 2xx response has no message id', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ messages: [] }));

    const error = await makeClient(fetchImpl)
      .sendTemplate({ to: PHONE, templateName: 't', language: 'he', bodyParameters: [] })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(WhatsAppSendError);
    expect((error as WhatsAppSendError).code).toBeNull();
    expect((error as WhatsAppSendError).message).toMatch(/no message id/i);
  });

  it('uses a null code when a failed response has no Graph error body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({}, 500));

    const error = await makeClient(fetchImpl)
      .sendText({ to: PHONE, body: 'x' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(WhatsAppSendError);
    expect((error as WhatsAppSendError).code).toBeNull();
  });

  it('never puts the recipient or the access token in an error message', async () => {
    const failing = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: 100, message: 'Invalid parameter' } }, 400));
    const empty = vi.fn().mockResolvedValue(jsonResponse({ messages: [] }));

    for (const fetchImpl of [failing, empty]) {
      const error = (await makeClient(fetchImpl)
        .sendText({ to: PHONE, body: 'x' })
        .catch((e: unknown) => e)) as Error;
      expect(error.message).not.toContain(PHONE);
      expect(error.message).not.toContain('541234567');
      expect(error.message).not.toContain(TOKEN);
    }
  });
});

describe('WhatsAppClient with a token provider', () => {
  const okSend = () => vi.fn().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid.ok' }] }));

  it('sends with the token the provider returns', async () => {
    const fetchImpl = okSend();
    const tokens = { get: vi.fn(async () => 'provided-token'), invalidate: vi.fn() };
    const client = new WhatsAppClient({ phoneNumberId: '1234567890', accessToken: tokens, fetchImpl });

    await client.sendText({ to: PHONE, body: 'x' });

    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer provided-token');
  });

  it('drops the cached token when Meta says it is invalid (code 190)', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: 190, message: 'Invalid OAuth access token' } }, 401));
    const tokens = { get: vi.fn(async () => 'stale-token'), invalidate: vi.fn() };
    const client = new WhatsAppClient({ phoneNumberId: '1234567890', accessToken: tokens, fetchImpl });

    const error = await client.sendText({ to: PHONE, body: 'x' }).catch((e: unknown) => e);

    expect((error as WhatsAppSendError).code).toBe(190);
    expect(tokens.invalidate).toHaveBeenCalledTimes(1);
  });

  it('keeps the token on any other Meta error', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: 131026, message: 'Undeliverable' } }, 400));
    const tokens = { get: vi.fn(async () => 'good-token'), invalidate: vi.fn() };
    const client = new WhatsAppClient({ phoneNumberId: '1234567890', accessToken: tokens, fetchImpl });

    await client.sendText({ to: PHONE, body: 'x' }).catch(() => undefined);

    expect(tokens.invalidate).not.toHaveBeenCalled();
  });

  it('calls nothing at Meta when the token cannot be fetched', async () => {
    const fetchImpl = okSend();
    const tokens = { get: vi.fn(async () => Promise.reject(new Error('hub down'))), invalidate: vi.fn() };
    const client = new WhatsAppClient({ phoneNumberId: '1234567890', accessToken: tokens, fetchImpl });

    const error = await client.sendText({ to: PHONE, body: 'x' }).catch((e: unknown) => e);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(error).toBeInstanceOf(WhatsAppSendError);
    expect((error as WhatsAppSendError).code).toBeNull();
    expect((error as Error).message).toBe('WhatsApp access token unavailable: token provider failed');
  });
});
