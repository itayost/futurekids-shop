import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({ admin: true }));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

import { GET } from './route';

const HUB_KEY = 'hub-key-secret';
const ENV = {
  WHATSAPP_PHONE_NUMBER_ID: '555',
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify',
  WHATSAPP_ACCESS_TOKEN: 'static-token-secret',
};

function setEnv(env: Record<string, string>) {
  for (const key of Object.keys(process.env).filter((k) => k.startsWith('WHATSAPP_'))) vi.stubEnv(key, '');
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

describe('GET /api/admin/whatsapp/connection', () => {
  beforeEach(() => {
    state.admin = true;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('is 401 without admin', async () => {
    state.admin = false;
    expect((await GET()).status).toBe(401);
  });

  it('says not-configured without the settings', async () => {
    setEnv({});
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: 'not-configured' });
  });

  it('returns the account and the dry run flag when Meta answers', async () => {
    setEnv(ENV);
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({ display_phone_number: '+972 50', status: 'CONNECTED', quality_rating: 'GREEN', whatsapp_business_manager_messaging_limit: 'TIER_250' }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const body = await (await GET()).json();

    expect(body).toEqual({
      state: 'connected',
      dryRun: true,
      account: { displayPhoneNumber: '+972 50', status: 'CONNECTED', qualityRating: 'GREEN', dailyLimit: 250 },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
    expect(JSON.stringify(body)).not.toContain('static-token-secret');
  });

  it('reports a hub refusal as an answer, with no key or token in it', async () => {
    setEnv({
      WHATSAPP_PHONE_NUMBER_ID: '556',
      WHATSAPP_APP_SECRET: 'app-secret',
      WHATSAPP_VERIFY_TOKEN: 'verify',
      WHATSAPP_HUB_URL: 'https://hub.example.test',
      WHATSAPP_HUB_API_KEY: HUB_KEY,
      WHATSAPP_DRY_RUN: 'false',
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));

    const res = await GET();
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ state: 'error', dryRun: false, reason: 'hub token request failed with status 404' });
    expect(text).not.toContain(HUB_KEY);
    expect(text).not.toContain('hub.example.test');
  });

  it('describes any other failure through describeError', async () => {
    setEnv({ ...ENV, WHATSAPP_PHONE_NUMBER_ID: '557' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: { code: 100, message: 'Bad id 972501234567' } }, { status: 400 })));

    const body = await (await GET()).json();

    expect(body.state).toBe('error');
    expect(body.reason).toBe('WhatsApp account status failed (100): Bad id [number]');
  });
});
