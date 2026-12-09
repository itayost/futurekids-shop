import { describe, expect, it } from 'vitest';
import { WhatsAppClient, type TemplateSendInput } from '@/lib/whatsapp/client';
import { staticToken } from '@/lib/whatsapp/token';
import { cartTemplatePayload } from './wa-cart-payload.mjs';

/** The request body the app's client sends to Meta for this input. */
async function appPayload(input: TemplateSendInput): Promise<unknown> {
  let body: unknown;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ messages: [{ id: 'wamid.test' }] }), { status: 200 });
  }) as unknown as typeof fetch;
  await new WhatsAppClient({ phoneNumberId: 'test-phone-id', accessToken: staticToken('test-token'), fetchImpl }).sendTemplate(input);
  return body;
}

describe('cartTemplatePayload', () => {
  it('is exactly the cart reminder payload the app sends', async () => {
    const expected = await appPayload({
      to: '+972501234567',
      templateName: 'cart_step1',
      language: 'he',
      bodyParameters: ['דנה'],
      urlButtonSuffix: 'tok123',
    });
    const actual = cartTemplatePayload({
      to: '+972501234567',
      templateName: 'cart_step1',
      firstName: 'דנה',
      urlSuffix: 'tok123',
    });
    expect(actual).toEqual(expected);
  });

  it('cleans the first name the way the app does', async () => {
    const expected = await appPayload({
      to: '+972501234567',
      templateName: 'cart_step1',
      language: 'he',
      bodyParameters: ['  דנה \n  כהן '],
      urlButtonSuffix: 'tok123',
    });
    const actual = cartTemplatePayload({
      to: '+972501234567',
      templateName: 'cart_step1',
      firstName: '  דנה \n  כהן ',
      urlSuffix: 'tok123',
    });
    expect(actual).toEqual(expected);
  });
});
