import { describe, expect, it } from 'vitest';
import { parseFailedDeliveries, parseMetaWebhook } from './meta-payload';

const OWN_NUMBER_ID = '111';

function envelope(messages: unknown[], phoneNumberId: string = OWN_NUMBER_ID) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '972500000000', phone_number_id: phoneNumberId },
              messages,
            },
          },
        ],
      },
    ],
  };
}

function textPayload({ phoneNumberId = OWN_NUMBER_ID, body = 'hello' } = {}) {
  return envelope(
    [{ from: '972541234567', id: 'wamid.TEXT', timestamp: '1757320000', type: 'text', text: { body } }],
    phoneNumberId,
  );
}

function statusPayload() {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '1', phone_number_id: '2' },
              statuses: [{ id: 'wamid.X', status: 'delivered', recipient_id: '972541234567' }],
            },
          },
        ],
      },
    ],
  };
}

function imagePayload() {
  return envelope([
    { from: '972541234567', id: 'wamid.IMG', timestamp: '1757320001', type: 'image', image: { id: 'm1' } },
  ]);
}

describe('parseMetaWebhook', () => {
  it('extracts a text message with its id, sender, type and text', () => {
    const [message] = parseMetaWebhook(textPayload({ body: 'הסר' }));
    expect(message).toEqual({
      wamid: 'wamid.TEXT',
      from: '972541234567',
      phoneNumberId: OWN_NUMBER_ID,
      text: 'הסר',
      messageType: 'text',
    });
  });

  it('carries the receiving phone number id', () => {
    expect(parseMetaWebhook(textPayload({ phoneNumberId: '111', body: 'הסר' }))[0].phoneNumberId).toBe('111');
  });

  it('returns nothing for a status-only callback', () => {
    expect(parseMetaWebhook(statusPayload())).toEqual([]);
  });

  it('keeps an image message with empty text', () => {
    expect(parseMetaWebhook(imagePayload())[0]).toMatchObject({ messageType: 'image', text: '' });
  });

  it('handles several messages across several entries and changes', () => {
    const one = textPayload();
    const body = { ...one, entry: [...one.entry, ...one.entry, ...one.entry] };
    expect(parseMetaWebhook(body)).toHaveLength(3);
  });

  it('returns an empty array rather than throwing on junk', () => {
    const junk = [null, undefined, 42, 'text', [], {}, { entry: 'not an array' }, { entry: [null, 5, 'x'] }];
    for (const value of junk) {
      expect(parseMetaWebhook(value)).toEqual([]);
    }
  });

  it('skips a malformed message without dropping its valid siblings', () => {
    const body = envelope([
      null,
      'junk',
      { from: 5, id: 'wamid.BAD1', type: 'text' },
      { from: '972541234567', type: 'text' },
      { from: '972541234567', id: 'wamid.OK', type: 'text', text: { body: 'hi' } },
    ]);
    const parsed = parseMetaWebhook(body);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].wamid).toBe('wamid.OK');
  });

  it('skips messages when the metadata has no phone number id', () => {
    const body = envelope([{ from: '972541234567', id: 'wamid.A', type: 'text', text: { body: 'x' } }]);
    delete (body.entry[0].changes[0].value as Record<string, unknown>).metadata;
    expect(parseMetaWebhook(body)).toEqual([]);
  });

  it('survives a text object whose body has the wrong type', () => {
    const body = envelope([{ from: '972541234567', id: 'wamid.A', type: 'text', text: { body: 7 } }]);
    expect(parseMetaWebhook(body)[0].text).toBe('');
  });
});

describe('quick reply and interactive replies', () => {
  const buttonMessage = (button: unknown, extra: Record<string, unknown> = {}) =>
    envelope([{ id: 'wamid.BUTTON', from: '972541234567', type: 'button', button, ...extra }]);

  it('reads the label of a tapped quick reply as the message text', () => {
    const [message] = parseMetaWebhook(buttonMessage({ payload: 'הסרה מרשימה', text: 'הסרה מרשימה' }));
    expect(message.text).toBe('הסרה מרשימה');
    expect(message.messageType).toBe('button');
  });

  it('still prefers a real text body when both are present', () => {
    const body = buttonMessage({ text: 'הסרה מרשימה' }, { text: { body: 'שלום' } });
    expect(parseMetaWebhook(body)[0].text).toBe('שלום');
  });

  it('survives a button object with no text', () => {
    expect(parseMetaWebhook(buttonMessage({ payload: 'x' }))[0].text).toBe('');
  });

  it('reads an interactive button reply title', () => {
    const body = envelope([
      {
        id: 'wamid.INT',
        from: '972541234567',
        type: 'interactive',
        interactive: { type: 'button_reply', button_reply: { id: 'b1', title: 'הסרה מרשימה' } },
      },
    ]);
    expect(parseMetaWebhook(body)[0].text).toBe('הסרה מרשימה');
  });
});

describe('parseFailedDeliveries', () => {
  const withStatuses = (statuses: unknown[], phoneNumberId: string | null = OWN_NUMBER_ID) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: { metadata: phoneNumberId === null ? {} : { phone_number_id: phoneNumberId }, statuses },
          },
        ],
      },
    ],
  });

  it('reads failed statuses and ignores sent, delivered and read', () => {
    const body = withStatuses([
      { id: 'w1', status: 'failed', errors: [{ code: 131049, title: 'x' }] },
      { id: 'w2', status: 'sent' },
      { id: 'w3', status: 'delivered' },
      { id: 'w4', status: 'read' },
    ]);
    expect(parseFailedDeliveries(body)).toEqual([{ wamid: 'w1', phoneNumberId: OWN_NUMBER_ID, code: 131049 }]);
  });

  it('a failed status without a usable code gets a null code', () => {
    const body = withStatuses([
      { id: 'a', status: 'failed' },
      { id: 'b', status: 'failed', errors: [] },
      { id: 'c', status: 'failed', errors: [{ code: '131049' }] },
      { id: 'd', status: 'failed', errors: [{ code: 1.5 }] },
      { id: 'e', status: 'failed', errors: 'nope' },
    ]);
    expect(parseFailedDeliveries(body).map((f) => f.code)).toEqual([null, null, null, null, null]);
  });

  it('a malformed status never throws and never drops the messages beside it', () => {
    const body = withStatuses([
      null,
      'text',
      42,
      [],
      { status: 'failed' },
      { id: 7, status: 'failed' },
      { id: '', status: 'failed' },
      { id: 'good', status: 'failed', errors: [{ code: 131050 }] },
    ]);
    expect(parseFailedDeliveries(body)).toEqual([{ wamid: 'good', phoneNumberId: OWN_NUMBER_ID, code: 131050 }]);
  });

  it('yields nothing without a phone number id, and never throws on junk bodies', () => {
    expect(parseFailedDeliveries(withStatuses([{ id: 'w', status: 'failed' }], null))).toEqual([]);
    for (const junk of [null, undefined, 'x', 3, [], {}, { entry: 'x' }, { entry: [null, { changes: 5 }] }]) {
      expect(parseFailedDeliveries(junk)).toEqual([]);
    }
  });

  it('a code outside the int4 range counts as null', () => {
    const body = withStatuses([
      { id: 'a', status: 'failed', errors: [{ code: 2147483648 }] },
      { id: 'b', status: 'failed', errors: [{ code: -2147483649 }] },
      { id: 'c', status: 'failed', errors: [{ code: 2147483647 }] },
      { id: 'd', status: 'failed', errors: [{ code: -2147483648 }] },
      { id: 'e', status: 'failed', errors: [{ code: 1e21 }] },
    ]);
    expect(parseFailedDeliveries(body).map((f) => f.code)).toEqual([null, null, 2147483647, -2147483648, null]);
  });

  it('malformed statuses beside a good one and a removal message in the same value drop neither', () => {
    const body = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: OWN_NUMBER_ID },
                messages: [{ id: 'm1', from: '972501234567', type: 'text', text: { body: 'הסר' } }],
                statuses: [null, 7, { status: 'failed' }, { id: 'good', status: 'failed', errors: [{ code: 131049 }] }],
              },
            },
          ],
        },
      ],
    };
    expect(parseMetaWebhook(body).map((m) => m.text)).toEqual(['הסר']);
    expect(parseFailedDeliveries(body)).toEqual([{ wamid: 'good', phoneNumberId: OWN_NUMBER_ID, code: 131049 }]);
  });
});
