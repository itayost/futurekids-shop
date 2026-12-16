import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({
  statements: [] as { text: string; values: unknown[] }[],
  failOptOut: false,
  failRecipients: false,
  sentRows: [] as unknown[],
}));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    db.statements.push({ text, values });
    if (text.includes('INSERT INTO wa_inbound_messages')) return [{ wamid: 'x' }];
    if (text.includes('INSERT INTO wa_opt_outs') && db.failOptOut) throw new Error('db down');
    if (text.includes('campaign_recipients') && db.failRecipients) throw new Error('db down');
    if (text.includes('SELECT campaign_id, phone FROM campaign_recipients')) return db.sentRows;
    if (text.includes('INSERT INTO wa_opt_outs')) return [{ phone: 'x' }];
    return [];
  },
}));

import { wamidRef } from '@/lib/whatsapp/log-ref';
import { GET, POST } from './route';

// A realistic message id. Base64-decoded, it carries the sender's number.
const WAMID = 'wamid.HBgMOTcyNTAxMjM0NTY3FQIAEhgUM0VCMDRBQjM2RTRDMEQ5NkU4NjMA';

const SECRET = 'test-app-secret';
const VERIFY = 'test-verify-token';
const OWN_ID = 'own-phone-id';

const stubConfig = () => {
  vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', OWN_ID);
  vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-access-token');
  vi.stubEnv('WHATSAPP_APP_SECRET', SECRET);
  vi.stubEnv('WHATSAPP_VERIFY_TOKEN', VERIFY);
  vi.stubEnv('WHATSAPP_CART_TEMPLATE_STEP1', 'step1');
  vi.stubEnv('WHATSAPP_DRY_RUN', 'true');
};

const sign = (raw: string) => 'sha256=' + createHmac('sha256', SECRET).update(raw).digest('hex');

function webhook(messages: unknown[], phoneNumberId = OWN_ID) {
  return {
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: phoneNumberId }, messages } }] }],
  };
}

function post(body: unknown, signature?: string) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return POST(
    new Request('http://localhost/api/webhooks/whatsapp', {
      method: 'POST',
      body: raw,
      headers: { 'x-hub-signature-256': signature ?? sign(raw) },
    }) as NextRequest,
  );
}

const get = (query: string) =>
  GET(new Request(`http://localhost/api/webhooks/whatsapp?${query}`) as NextRequest);

const optOutWrites = () => db.statements.filter((s) => s.text.includes('INSERT INTO wa_opt_outs'));

describe('WhatsApp webhook route', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    db.statements = [];
    db.failOptOut = false;
    db.failRecipients = false;
    db.sentRows = [];
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    stubConfig();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('GET echoes the challenge for the right verify token', async () => {
    const res = await get(`hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=abc123`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('abc123');
  });

  it('GET answers 403 for a wrong token or mode', async () => {
    expect((await get('hub.mode=subscribe&hub.verify_token=nope&hub.challenge=abc')).status).toBe(403);
    expect((await get(`hub.mode=other&hub.verify_token=${VERIFY}&hub.challenge=abc`)).status).toBe(403);
  });

  it('POST rejects a bad signature with 403 and handles nothing', async () => {
    const body = webhook([{ id: 'w1', from: '972501234567', type: 'text', text: { body: 'הסר' } }]);
    const res = await post(body, 'sha256=' + '0'.repeat(64));
    expect(res.status).toBe(403);
    expect(db.statements).toHaveLength(0);
  });

  it('POST records an opt-out for "הסר" and sends nothing to Meta in dry run', async () => {
    const body = webhook([{ id: 'w1', from: '972501234567', type: 'text', text: { body: 'הסר' } }]);
    const res = await post(body);
    expect(res.status).toBe(200);
    expect(optOutWrites()).toHaveLength(1);
    expect(optOutWrites()[0].values).toEqual(['+972501234567', 'reply', 'הסר']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POST answers 200 for status callbacks, images, and another number, recording no opt-out', async () => {
    const status = { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: OWN_ID }, statuses: [{ id: 's1', status: 'read' }] } }] }] };
    const image = webhook([{ id: 'w2', from: '972501234567', type: 'image', image: { id: 'img' } }]);
    const other = webhook([{ id: 'w3', from: '972501234567', type: 'text', text: { body: 'הסר' } }], 'other-id');

    for (const body of [status, image, other]) {
      expect((await post(body)).status).toBe(200);
    }
    expect(optOutWrites()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POST answers 500 when an opt-out write fails, still handles the next message, and frees the gate', async () => {
    db.failOptOut = true;
    const body = webhook([
      { id: 'w1', from: '972501234567', type: 'text', text: { body: 'הסר' } },
      { id: 'w2', from: '972509876543', type: 'text', text: { body: 'שלום' } },
    ]);
    const res = await post(body);
    expect(res.status).toBe(500);
    const inserts = db.statements.filter((s) => s.text.includes('INSERT INTO wa_inbound_messages'));
    expect(inserts.map((s) => s.values[0])).toEqual(['w1', 'w2']);
    const deletes = db.statements.filter((s) => s.text.includes('DELETE FROM wa_inbound_messages'));
    expect(deletes.map((s) => s.values[0])).toEqual(['w1']);
  });

  it('POST logs a failed message by reference, never by its id or number', async () => {
    db.failOptOut = true;
    const res = await post(webhook([{ id: WAMID, from: '972501234567', type: 'text', text: { body: 'הסר' } }]));
    expect(res.status).toBe(500);
    const lines = [
      ...vi.mocked(console.info).mock.calls,
      ...vi.mocked(console.warn).mock.calls,
      ...vi.mocked(console.error).mock.calls,
    ].map((call) => call.map(String).join(' '));
    expect(lines.some((line) => line.includes(wamidRef(WAMID)))).toBe(true);
    for (const line of lines) {
      expect(line).not.toContain(WAMID);
      expect(line).not.toContain('972501234567');
    }
  });

  it('POST answers 200 for a signed body that is not JSON', async () => {
    expect((await post('not json')).status).toBe(200);
  });

  it('GET answers 503 without a verify token, POST answers 503 without the app secret', async () => {
    vi.stubEnv('WHATSAPP_VERIFY_TOKEN', '');
    expect((await get('hub.mode=subscribe')).status).toBe(503);
    vi.stubEnv('WHATSAPP_VERIFY_TOKEN', VERIFY);
    vi.stubEnv('WHATSAPP_APP_SECRET', '');
    expect((await post(webhook([]))).status).toBe(503);
  });

  it('GET passes the check with only the verify token set, as when the hub connects the number', async () => {
    vi.unstubAllEnvs();
    for (const key of ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_CART_TEMPLATE_STEP1']) {
      vi.stubEnv(key, '');
    }
    vi.stubEnv('WHATSAPP_VERIFY_TOKEN', VERIFY);
    const res = await get(`hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=hub-check`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('hub-check');
  });

  it('POST records an opt-out before any template is set', async () => {
    vi.stubEnv('WHATSAPP_CART_TEMPLATE_STEP1', '');
    const body = webhook([{ id: 'w1', from: '972501234567', type: 'text', text: { body: 'הסר' } }]);
    expect((await post(body)).status).toBe(200);
    expect(optOutWrites()).toHaveLength(1);
  });

  it('POST sends the confirmation with the token fetched from the hub', async () => {
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', '');
    vi.stubEnv('WHATSAPP_HUB_URL', 'https://hub.example.test');
    vi.stubEnv('WHATSAPP_HUB_API_KEY', 'hub-key');
    vi.stubEnv('WHATSAPP_DRY_RUN', 'false');
    fetchMock.mockImplementation(async (url: string | URL) =>
      String(url).startsWith('https://hub.example.test/')
        ? new Response(JSON.stringify({ phoneNumberId: OWN_ID, accessToken: 'hub-token' }), { status: 200 })
        : new Response(JSON.stringify({ messages: [{ id: 'wamid.sent' }] }), { status: 200 }),
    );

    const body = webhook([{ id: 'w1', from: '972501234567', type: 'text', text: { body: 'הסר' } }]);
    expect((await post(body)).status).toBe(200);

    const graphCall = fetchMock.mock.calls.find(([url]) => String(url).startsWith('https://graph.facebook.com/'));
    expect(graphCall?.[1].headers.Authorization).toBe('Bearer hub-token');
  });

  describe('failed deliveries', () => {
    const failedStatus = (id: string, code = 131049, phoneNumberId = OWN_ID) => ({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: { metadata: { phone_number_id: phoneNumberId }, statuses: [{ id, status: 'failed', errors: [{ code }] }] },
            },
          ],
        },
      ],
    });
    const failureWrites = () => db.statements.filter((s) => s.text.includes('UPDATE campaign_recipients'));

    it('POST marks a campaign message that Meta could not deliver and answers 200', async () => {
      db.sentRows = [{ campaign_id: 5, phone: '+972501234567' }];
      expect((await post(failedStatus('wamid.abc'))).status).toBe(200);
      expect(failureWrites()).toHaveLength(1);
    });

    it('POST answers 500 when a failed delivery cannot be saved, so Meta sends it again', async () => {
      db.failRecipients = true;
      expect((await post(failedStatus('wamid.abc'))).status).toBe(500);
    });

    it('POST handles the removal request even when a failed delivery in the same body breaks, and answers 500', async () => {
      db.failRecipients = true;
      const body = {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  metadata: { phone_number_id: OWN_ID },
                  messages: [{ id: 'w1', from: '972501234567', type: 'text', text: { body: 'הסר' } }],
                  statuses: [{ id: 'wamid.a', status: 'failed' }, { id: 'wamid.b', status: 'failed' }],
                },
              },
            ],
          },
        ],
      };
      expect((await post(body)).status).toBe(500);
      expect(optOutWrites()).toHaveLength(1);
      expect(db.statements.filter((s) => s.text.includes('SELECT campaign_id, phone FROM campaign_recipients'))).toHaveLength(2);
    });

    const mixedBody = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: OWN_ID },
                // The failed status comes first in the body on purpose: order in the body must not matter.
                statuses: [{ id: 'wamid.a', status: 'failed', errors: [{ code: 131049 }] }],
                messages: [{ id: 'w1', from: '972501234567', type: 'text', text: { body: 'הסר' } }],
              },
            },
          ],
        },
      ],
    };

    it('POST handles inbound messages before failed deliveries', async () => {
      db.sentRows = [{ campaign_id: 5, phone: '+972501234567' }];
      expect((await post(mixedBody)).status).toBe(200);
      const optOutAt = db.statements.findIndex((s) => s.text.includes('INSERT INTO wa_opt_outs'));
      const recipientsAt = db.statements.findIndex((s) => s.text.includes('campaign_recipients'));
      expect(optOutAt).toBeGreaterThanOrEqual(0);
      expect(recipientsAt).toBeGreaterThan(optOutAt);
    });

    it('POST still writes a failed delivery when an inbound message of the same body fails, and answers 500', async () => {
      db.failOptOut = true;
      db.sentRows = [{ campaign_id: 5, phone: '+972501234567' }];
      expect((await post(mixedBody)).status).toBe(500);
      expect(failureWrites()).toHaveLength(1);
    });

    it('POST ignores a failed delivery for another number and answers 200', async () => {
      expect((await post(failedStatus('wamid.abc', 131049, 'other-id'))).status).toBe(200);
      expect(db.statements).toHaveLength(0);
    });

    it('POST never logs the message id of a failed delivery', async () => {
      db.failRecipients = true;
      await post(failedStatus(WAMID));
      const lines = [...vi.mocked(console.info).mock.calls, ...vi.mocked(console.error).mock.calls].map((c) => c.join(' '));
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line).not.toContain(WAMID);
      expect(lines.some((l) => l.includes(wamidRef(WAMID)))).toBe(true);
    });
  });
});
