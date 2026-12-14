import { describe, expect, it, vi } from 'vitest';
import { GraphClient, WhatsAppSendError, WhatsAppTokenError } from './graph';
import { HubTokenError, staticToken } from './token';

describe('GraphClient.request', () => {
  it('posts json with the token in the header and a timeout', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ ok: 1 }));
    const graph = new GraphClient({ accessToken: staticToken('tok'), fetchImpl });

    const result = await graph.request<{ ok: number }>({ action: 'send', method: 'POST', path: '/9/messages', json: { a: 1 } });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(result).toEqual({ ok: 1 });
    expect(url).toBe('https://graph.facebook.com/v23.0/9/messages');
    expect(init.headers).toEqual({ Authorization: 'Bearer tok', 'Content-Type': 'application/json' });
    expect(init.body).toBe('{"a":1}');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends bytes as they are, with the caller headers', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({}));
    const graph = new GraphClient({ accessToken: staticToken('tok'), fetchImpl });
    const bytes = new Uint8Array([1, 2, 3]);

    await graph.request({ action: 'upload', method: 'POST', path: '/up', bytes, headers: { file_offset: '0' } });

    const init = fetchImpl.mock.calls[0][1];
    expect(init.body).toBe(bytes);
    expect(init.headers).toEqual({ Authorization: 'Bearer tok', file_offset: '0' });
  });

  it('uses the OAuth scheme when asked, and a caller header cannot replace Authorization', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({}));
    const graph = new GraphClient({ accessToken: staticToken('tok'), fetchImpl });

    await graph.request({ action: 'a', method: 'POST', path: '/up', authScheme: 'OAuth' });
    await graph.request({ action: 'b', method: 'POST', path: '/up', headers: { authorization: 'Bearer other', X: '1' } });

    expect(fetchImpl.mock.calls[0][1].headers).toEqual({ Authorization: 'OAuth tok' });
    expect(fetchImpl.mock.calls[1][1].headers).toEqual({ Authorization: 'Bearer tok', X: '1' });
  });

  it('names the action, code, Meta detail and user message in a refusal', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(Response.json({ error: { code: 131049, message: 'Limit', error_user_msg: 'נסו מאוחר יותר' } }, { status: 400 }));
    const graph = new GraphClient({ accessToken: staticToken('tok'), fetchImpl });

    const error = (await graph.request({ action: 'send', method: 'POST', path: '/x' }).catch((e: unknown) => e)) as WhatsAppSendError;

    expect(error).toBeInstanceOf(WhatsAppSendError);
    expect(error.message).toBe('WhatsApp send failed (131049): Limit');
    expect(error.code).toBe(131049);
    expect(error.userMessage).toBe('נסו מאוחר יותר');
  });

  it('invalidates the token on code 190', async () => {
    const invalidate = vi.fn();
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ error: { code: 190, message: 'expired' } }, { status: 401 }));
    const graph = new GraphClient({ accessToken: { get: async () => 'tok', invalidate }, fetchImpl });

    await graph.request({ action: 'send', method: 'GET', path: '/x' }).catch(() => null);

    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('keeps a hub refusal as the cause of the thrown error', async () => {
    const tokens = { get: async () => Promise.reject(new HubTokenError(404)), invalidate: vi.fn() };
    const graph = new GraphClient({ accessToken: tokens, fetchImpl: vi.fn() });

    const error = (await graph.request({ action: 'send', method: 'GET', path: '/x' }).catch((e: unknown) => e)) as WhatsAppSendError;

    expect(error.message).toBe('WhatsApp access token unavailable: hub token request failed with status 404');
    expect(error.cause).toBeInstanceOf(HubTokenError);
    expect(error).toBeInstanceOf(WhatsAppTokenError);
    expect(error.code).toBeNull();
  });

  it('a failed token is a WhatsAppTokenError, a Meta refusal is not', async () => {
    const tokens = { get: async () => Promise.reject(new Error('boom')), invalidate: vi.fn() };
    const failing = new GraphClient({ accessToken: tokens, fetchImpl: vi.fn() });
    const error = await failing.request({ action: 'a', method: 'GET', path: '/x' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WhatsAppTokenError);
    expect(error).toBeInstanceOf(WhatsAppSendError);

    const refused = new GraphClient({
      accessToken: staticToken('tok'),
      fetchImpl: vi.fn().mockResolvedValue(Response.json({ error: { code: 100 } }, { status: 400 })),
    });
    const refusal = await refused.request({ action: 'a', method: 'GET', path: '/x' }).catch((e: unknown) => e);
    expect(refusal).not.toBeInstanceOf(WhatsAppTokenError);
  });

  it('lets a failed fetch through unwrapped, so a timeout is not a Meta refusal', async () => {
    const timeout = new DOMException('timed out', 'TimeoutError');
    const graph = new GraphClient({ accessToken: staticToken('tok'), fetchImpl: vi.fn().mockRejectedValue(timeout) });

    const error = await graph.request({ action: 'send', method: 'GET', path: '/x' }).catch((e: unknown) => e);

    expect(error).toBe(timeout);
    expect(error).not.toBeInstanceOf(WhatsAppSendError);
  });
});
