import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendBatch, type OutgoingEmail } from './resend-batch';

const env = { RESEND_API_KEY: 'test-key', EMAIL_FROM: 'shop@x.test' };

let calls: [string, { headers: Record<string, string>; body: string; signal?: AbortSignal }][];
let fetchFn: ReturnType<typeof vi.fn>;

function email(over: Partial<OutgoingEmail> = {}): OutgoingEmail {
  return {
    to: 'dana@x.test',
    toName: 'דנה',
    subject: 'פרסומת: שלום',
    html: '<p>hi</p>',
    text: 'hi',
    headers: { 'List-Unsubscribe': '<https://x.test/u>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    campaignId: 7,
    ...over,
  };
}

function reply(status: number, body: unknown) {
  fetchFn = vi.fn(async (url: string, init: never) => {
    calls.push([url, init]);
    return new Response(JSON.stringify(body), { status });
  });
}

async function answer(status: number, body: unknown) {
  reply(status, body);
  return sendBatch([email()], { idempotencyKey: 'k1', fetchFn: fetchFn as unknown as typeof fetch, env });
}

beforeEach(() => {
  calls = [];
  reply(200, { data: [{ id: 'r1' }] });
});

describe('sendBatch request', () => {
  it('sends one request with every email, the key and the campaign tag', async () => {
    await sendBatch([email({ subject: 'פרסומת: "חידה" 🎁', toName: 'דנה <x>' })], {
      idempotencyKey: 'k1',
      fetchFn: fetchFn as unknown as typeof fetch,
      env,
    });
    expect(calls).toHaveLength(1);
    const [url, init] = calls[0];
    expect(url).toBe('https://api.resend.com/emails/batch');
    expect(init.headers['Idempotency-Key']).toBe('k1');
    expect(init.headers.Authorization).toBe('Bearer test-key');
    expect(init.signal).toBeDefined();
    const [sent] = JSON.parse(init.body);
    expect(sent.subject).toBe('פרסומת: "חידה" 🎁');
    expect(sent.to).toEqual(['דנה x <dana@x.test>']);
    expect(sent.tags).toEqual([{ name: 'campaign', value: '7' }]);
    expect(sent.from).toBe('KidCode <shop@x.test>');
    expect(sent.headers['List-Unsubscribe']).toBe('<https://x.test/u>');
    expect(sent.text).toBe('hi');
  });

  it('uses just the address when the name is empty after cleaning', async () => {
    await sendBatch([email({ toName: '<>"' })], { idempotencyKey: 'k', fetchFn: fetchFn as unknown as typeof fetch, env });
    expect(JSON.parse(calls[0][1].body)[0].to).toEqual(['dana@x.test']);
  });

  it('collapses line breaks and tabs in the subject', async () => {
    await sendBatch([email({ subject: 'a\r\nb\tc\nd' })], { idempotencyKey: 'k', fetchFn: fetchFn as unknown as typeof fetch, env });
    expect(JSON.parse(calls[0][1].body)[0].subject).toBe('a b c d');
  });

  it('uses EMAIL_FROM_NAME, cleaned, when set', async () => {
    await sendBatch([email()], {
      idempotencyKey: 'k',
      fetchFn: fetchFn as unknown as typeof fetch,
      env: { ...env, EMAIL_FROM_NAME: 'Kid<Code>' },
    });
    expect(JSON.parse(calls[0][1].body)[0].from).toBe('Kid Code <shop@x.test>');
  });
});

describe('sendBatch outcomes', () => {
  it.each([
    [200, { data: [{ id: 'r1' }] }, { kind: 'sent', ids: ['r1'] }],
    [422, { name: 'validation_error', message: 'bad' }, { kind: 'invalid', message: 'bad' }],
    [429, { name: 'daily_quota_exceeded' }, { kind: 'quota', period: 'daily' }],
    [429, { name: 'monthly_quota_exceeded' }, { kind: 'quota', period: 'monthly' }],
    [429, { name: 'rate_limit_exceeded' }, { kind: 'rate-limited' }],
    [401, {}, { kind: 'auth' }],
    [403, { name: 'validation_error', message: 'domain not verified' }, { kind: 'auth' }],
    [403, { name: 'invalid_api_key' }, { kind: 'auth' }],
    [400, { name: 'invalid_idempotency_key', message: 'bad key' }, { kind: 'invalid', message: 'bad key' }],
    [500, {}, { kind: 'unknown', message: expect.any(String) }],
    [409, { name: 'concurrent_idempotent_requests' }, { kind: 'unknown', message: expect.any(String) }],
  ])('sorts %s into its kind', async (status, body, expected) => {
    expect(await answer(status, body)).toEqual(expected);
  });

  it('reads an error nested under an error key too', async () => {
    expect(await answer(429, { error: { name: 'monthly_quota_exceeded' } })).toEqual({ kind: 'quota', period: 'monthly' });
  });

  it('is unknown when the line drops', async () => {
    fetchFn = vi.fn(async () => {
      throw new Error('socket hang up');
    });
    const result = await sendBatch([email()], { idempotencyKey: 'k', fetchFn: fetchFn as unknown as typeof fetch, env });
    expect(result).toEqual({ kind: 'unknown', message: expect.stringContaining('socket hang up') });
  });

  it('is unknown when the ids do not match the emails', async () => {
    expect(await answer(200, { data: [] })).toEqual({ kind: 'unknown', message: expect.any(String) });
  });

  it('is not configured without RESEND_API_KEY or EMAIL_FROM', async () => {
    for (const bad of [{ EMAIL_FROM: 'shop@x.test' }, { RESEND_API_KEY: 'k' }, {}]) {
      reply(200, { data: [{ id: 'r1' }] });
      const result = await sendBatch([email()], { idempotencyKey: 'k', fetchFn: fetchFn as unknown as typeof fetch, env: bad });
      expect(result).toEqual({ kind: 'not-configured' });
      expect(fetchFn).not.toHaveBeenCalled();
    }
  });

  it('never puts an address in the message it returns', async () => {
    const result = await answer(500, { message: 'cannot deliver to dana@x.test' });
    expect(result.kind).toBe('unknown');
    const message = (result as { message: string }).message;
    expect(message).toContain('[email]');
    expect(message).not.toContain('dana@x.test');
    const invalid = await answer(422, { name: 'validation_error', message: 'bad dana@x.test' });
    expect(JSON.stringify(invalid)).not.toContain('dana@x.test');
  });
});
