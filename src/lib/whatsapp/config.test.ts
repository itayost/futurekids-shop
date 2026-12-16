import { describe, expect, it, vi } from 'vitest';
import { loadMarketingConfig, loadVerifyToken, loadWebhookConfig, loadWhatsAppConfig } from './config';

const FULL_ENV: Record<string, string | undefined> = {
  WHATSAPP_PHONE_NUMBER_ID: 'pn-id',
  WHATSAPP_ACCESS_TOKEN: 'access-token',
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify-token',
  WHATSAPP_CART_TEMPLATE_STEP1: 'step1',
  WHATSAPP_CART_TEMPLATE_STEP2: 'step2',
  WHATSAPP_CART_TEMPLATE_STEP3: 'step3',
  WHATSAPP_DRY_RUN: 'false',
};

// The number connected through the nexora hub: no token in the environment.
const HUB_ENV: Record<string, string | undefined> = {
  ...FULL_ENV,
  WHATSAPP_ACCESS_TOKEN: undefined,
  WHATSAPP_HUB_URL: 'https://hub.example.test',
  WHATSAPP_HUB_API_KEY: 'hub-key',
};

describe('loadWhatsAppConfig', () => {
  it('reads every value from a complete environment', () => {
    expect(loadWhatsAppConfig(FULL_ENV)).toEqual({
      phoneNumberId: 'pn-id',
      token: { kind: 'static', accessToken: 'access-token' },
      appSecret: 'app-secret',
      verifyToken: 'verify-token',
      cartTemplates: ['step1', 'step2', 'step3'],
      dryRun: false,
    });
  });

  it('is null when step 1 template or a credential is missing', () => {
    expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_CART_TEMPLATE_STEP1: undefined })).toBeNull();
    expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_APP_SECRET: '' })).toBeNull();
    expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_PHONE_NUMBER_ID: undefined })).toBeNull();
    expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_ACCESS_TOKEN: undefined })).toBeNull();
    expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_VERIFY_TOKEN: '' })).toBeNull();
  });

  it('stops the template list at the first missing step', () => {
    expect(
      loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_CART_TEMPLATE_STEP2: undefined })!.cartTemplates,
    ).toEqual(['step1']);
    expect(
      loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_CART_TEMPLATE_STEP3: '' })!.cartTemplates,
    ).toEqual(['step1', 'step2']);
  });

  it('is a dry run unless WHATSAPP_DRY_RUN is exactly "false"', () => {
    expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_DRY_RUN: undefined })!.dryRun).toBe(true);
    expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_DRY_RUN: 'FALSE' })!.dryRun).toBe(true);
    expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_DRY_RUN: 'false' })!.dryRun).toBe(false);
  });

  it('takes the token from the hub when the environment holds none', () => {
    expect(loadWhatsAppConfig(HUB_ENV)!.token).toEqual({
      kind: 'hub',
      hubUrl: 'https://hub.example.test',
      apiKey: 'hub-key',
    });
  });

  it('prefers a token set in the environment over the hub', () => {
    expect(loadWhatsAppConfig({ ...HUB_ENV, WHATSAPP_ACCESS_TOKEN: 'access-token' })!.token).toEqual({
      kind: 'static',
      accessToken: 'access-token',
    });
  });

  it('warns, without the key, when the hub address is set but not https', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    loadWhatsAppConfig({ ...HUB_ENV, WHATSAPP_HUB_URL: 'http://hub.example.test' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).not.toContain('hub-key');
    warn.mockRestore();
  });

  it('is null when the hub is half set or not https', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadWhatsAppConfig({ ...HUB_ENV, WHATSAPP_HUB_API_KEY: '' })).toBeNull();
    expect(loadWhatsAppConfig({ ...HUB_ENV, WHATSAPP_HUB_URL: undefined })).toBeNull();
    expect(loadWhatsAppConfig({ ...HUB_ENV, WHATSAPP_HUB_URL: 'http://hub.example.test' })).toBeNull();
    expect(loadWhatsAppConfig({ ...HUB_ENV, WHATSAPP_HUB_URL: 'not a url' })).toBeNull();
    vi.restoreAllMocks();
  });
});

describe('loadWebhookConfig', () => {
  it('needs no templates, so replies and opt-outs work before Meta approves them', () => {
    const noTemplates = {
      ...HUB_ENV,
      WHATSAPP_CART_TEMPLATE_STEP1: undefined,
      WHATSAPP_CART_TEMPLATE_STEP2: undefined,
      WHATSAPP_CART_TEMPLATE_STEP3: undefined,
    };
    expect(loadWebhookConfig(noTemplates)).toEqual({
      phoneNumberId: 'pn-id',
      token: { kind: 'hub', hubUrl: 'https://hub.example.test', apiKey: 'hub-key' },
      appSecret: 'app-secret',
      verifyToken: 'verify-token',
      dryRun: false,
    });
  });

  it('is null without the app secret, the number or a token source', () => {
    expect(loadWebhookConfig({ ...FULL_ENV, WHATSAPP_APP_SECRET: undefined })).toBeNull();
    expect(loadWebhookConfig({ ...FULL_ENV, WHATSAPP_PHONE_NUMBER_ID: undefined })).toBeNull();
    expect(loadWebhookConfig({ ...FULL_ENV, WHATSAPP_ACCESS_TOKEN: undefined })).toBeNull();
  });
});

describe('loadVerifyToken', () => {
  it('needs only the verify token, so Meta can check the webhook before the number exists', () => {
    expect(loadVerifyToken({ WHATSAPP_VERIFY_TOKEN: 'verify-token' })).toBe('verify-token');
  });

  it('is null when the verify token is missing or empty', () => {
    expect(loadVerifyToken({})).toBeNull();
    expect(loadVerifyToken({ WHATSAPP_VERIFY_TOKEN: '' })).toBeNull();
  });
});

describe('loadMarketingConfig', () => {
  const ENV = { ...FULL_ENV, WHATSAPP_WABA_ID: 'waba-1', WHATSAPP_APP_ID: 'app-1' };

  it('adds the account id, app id and limits to the webhook settings', () => {
    expect(loadMarketingConfig(ENV)).toMatchObject({
      phoneNumberId: 'pn-id',
      dryRun: false,
      wabaId: 'waba-1',
      appId: 'app-1',
      sendsPerMinute: 30,
      dailyCap: 200,
    });
  });

  it('is null without the account id or without the webhook settings', () => {
    expect(loadMarketingConfig({ ...ENV, WHATSAPP_WABA_ID: undefined })).toBeNull();
    expect(loadMarketingConfig({ ...ENV, WHATSAPP_VERIFY_TOKEN: undefined })).toBeNull();
  });

  it('turns images off without an app id', () => {
    expect(loadMarketingConfig({ ...ENV, WHATSAPP_APP_ID: undefined })?.appId).toBeNull();
  });

  it('reads the limits, and falls back to the defaults for anything but a positive integer', () => {
    const limits = (rate: string, cap: string) =>
      loadMarketingConfig({ ...ENV, CAMPAIGN_SEND_RATE_PER_MINUTE: rate, CAMPAIGN_DAILY_CAP: cap });
    expect(limits('12', '90')).toMatchObject({ sendsPerMinute: 12, dailyCap: 90 });
    for (const bad of ['0', '-5', '2.5', 'abc', '']) {
      expect(limits(bad, bad)).toMatchObject({ sendsPerMinute: 30, dailyCap: 200 });
    }
  });
});
