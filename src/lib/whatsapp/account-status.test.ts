import { describe, expect, it, vi } from 'vitest';
import { fetchAccountStatus, parseMessagingLimit } from './account-status';
import { GraphClient, WhatsAppSendError } from './graph';
import { staticToken } from './token';

function graphWith(fetchImpl: typeof fetch) {
  return new GraphClient({ accessToken: staticToken('wa-token'), fetchImpl });
}

describe('parseMessagingLimit', () => {
  it('reads the tier as a number of people', () => {
    expect(parseMessagingLimit('TIER_250')).toBe(250);
    expect(parseMessagingLimit('TIER_10K')).toBe(10_000);
    expect(parseMessagingLimit('TIER_100K')).toBe(100_000);
  });

  it('is null for an unlimited, unknown or missing tier', () => {
    expect(parseMessagingLimit('TIER_UNLIMITED')).toBeNull();
    expect(parseMessagingLimit('whatever')).toBeNull();
    expect(parseMessagingLimit(undefined)).toBeNull();
  });
});

describe('fetchAccountStatus', () => {
  it('sends the token in the header and never in the address', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      Response.json({
        display_phone_number: '+972 50-123-4567',
        status: 'CONNECTED',
        quality_rating: 'GREEN',
        whatsapp_business_manager_messaging_limit: 'TIER_250',
      }),
    );

    const status = await fetchAccountStatus(graphWith(fetchImpl), '123');

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(
      'https://graph.facebook.com/v23.0/123?fields=display_phone_number%2Cstatus%2Cquality_rating%2Cwhatsapp_business_manager_messaging_limit',
    );
    expect(init.method).toBe('GET');
    expect(init.headers.Authorization).toBe('Bearer wa-token');
    expect(url).not.toContain('wa-token');
    expect(status).toEqual({
      displayPhoneNumber: '+972 50-123-4567',
      status: 'CONNECTED',
      qualityRating: 'GREEN',
      dailyLimit: 250,
    });
  });

  it('throws a WhatsAppSendError when Meta refuses', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ error: { code: 100, message: 'Bad id' } }, { status: 400 }));
    const error = await fetchAccountStatus(graphWith(fetchImpl), '123').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WhatsAppSendError);
    expect((error as Error).message).toBe('WhatsApp account status failed (100): Bad id');
  });
});
