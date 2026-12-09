import { describe, expect, it, vi } from 'vitest';
import { HubTokenError, hubToken, staticToken } from './token';

const HUB = 'https://hub.example.test';
const KEY = 'nx_live_secret-key';
const PHONE_ID = '1234567890';

function okResponse(accessToken = 'hub-token') {
  return new Response(JSON.stringify({ phoneNumberId: PHONE_ID, wabaId: 'waba-1', accessToken }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function makeHub(fetchImpl: typeof fetch, now = () => 0) {
  return hubToken({ hubUrl: HUB, apiKey: KEY, phoneNumberId: PHONE_ID, fetchImpl, now });
}

describe('staticToken', () => {
  it('always returns the token it was given', async () => {
    const provider = staticToken('fixed');
    expect(await provider.get()).toBe('fixed');
    provider.invalidate();
    expect(await provider.get()).toBe('fixed');
  });
});

describe('hubToken', () => {
  it('asks the hub for the number with the API key as a bearer token', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse());

    expect(await makeHub(fetchImpl).get()).toBe('hub-token');

    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe(`${HUB}/api/v1/credentials?phone_number_id=${PHONE_ID}`);
    expect(init.headers).toEqual({ Authorization: `Bearer ${KEY}` });
  });

  it('serves the cached token for 10 minutes, then asks again', async () => {
    let clock = 0;
    const fetchImpl = vi.fn().mockImplementation(async () => okResponse());
    const provider = makeHub(fetchImpl, () => clock);

    await provider.get();
    clock = 10 * 60_000 - 1;
    await provider.get();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    clock = 10 * 60_000;
    await provider.get();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('shares one request between calls made at the same time', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => okResponse());
    const provider = makeHub(fetchImpl);

    const tokens = await Promise.all([provider.get(), provider.get(), provider.get()]);

    expect(tokens).toEqual(['hub-token', 'hub-token', 'hub-token']);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failure', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":"internal error"}', { status: 500 }))
      .mockImplementation(async () => okResponse());
    const provider = makeHub(fetchImpl);

    await expect(provider.get()).rejects.toBeInstanceOf(HubTokenError);
    expect(await provider.get()).toBe('hub-token');
  });

  it('asks again after invalidate', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(okResponse('old-token'))
      .mockResolvedValueOnce(okResponse('new-token'));
    const provider = makeHub(fetchImpl);

    expect(await provider.get()).toBe('old-token');
    provider.invalidate();
    expect(await provider.get()).toBe('new-token');
  });

  it('rejects a reply without an access token', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ phoneNumberId: PHONE_ID }), { status: 200 }),
    );

    const error = await makeHub(fetchImpl).get().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HubTokenError);
    expect((error as HubTokenError).status).toBe(502);
  });

  it('keeps the API key, hub address and number id out of the error message', async () => {
    const refused = vi.fn().mockResolvedValue(new Response('{"error":"not found"}', { status: 404 }));
    const offline = vi.fn().mockRejectedValue(new Error(`fetch failed for ${HUB}?key=${KEY}`));

    for (const fetchImpl of [refused, offline]) {
      const error = (await makeHub(fetchImpl).get().catch((e: unknown) => e)) as Error;
      expect(error).toBeInstanceOf(HubTokenError);
      expect(error.message).not.toContain(KEY);
      expect(error.message).not.toContain('hub.example.test');
      expect(error.message).not.toContain(PHONE_ID);
    }
  });
});
