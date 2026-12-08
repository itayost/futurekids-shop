import { describe, expect, it } from 'vitest';
import { loadWhatsAppConfig } from './config';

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

describe('loadWhatsAppConfig', () => {
  it('reads every value from a complete environment', () => {
    expect(loadWhatsAppConfig(FULL_ENV)).toEqual({
      phoneNumberId: 'pn-id',
      accessToken: 'access-token',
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
});
