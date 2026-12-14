import { describe, expect, it, vi } from 'vitest';
import { GraphClient } from './graph';
import { TemplateApi } from './template-api';
import { staticToken } from './token';

const TOKEN = 'tok-secret';
const FOOTER = { type: 'FOOTER', text: 'נשלח מ-KidCode. להסרה: הכפתור למטה או השיבו "הסר"' };

function setup(responses: unknown[], appId: string | null = 'app-1') {
  const fetchImpl = vi.fn();
  for (const response of responses) fetchImpl.mockResolvedValueOnce(Response.json(response));
  const graph = new GraphClient({ accessToken: staticToken(TOKEN), fetchImpl });
  const api = new TemplateApi({ graph, wabaId: 'waba-1', appId });
  const sentJson = () => JSON.parse(fetchImpl.mock.calls[0][1].body as string);
  return { api, fetchImpl, sentJson };
}

describe('TemplateApi.create', () => {
  it('sends the exact payload with an image, a name, the footer, a link button and the opt-out button', async () => {
    const { api, fetchImpl, sentJson } = setup([{ status: 'PENDING' }]);
    const result = await api.create({
      name: 'wa_20261220_k3x9ab',
      metaBody: 'היי {{1}}, יש ספר חדש',
      usesName: true,
      exampleName: 'דנה',
      button: { label: 'לספר', url: 'https://www.kidcode.org.il/' },
      headerHandle: '4::aW',
    });

    expect(result).toEqual({ status: 'PENDING' });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://graph.facebook.com/v23.0/waba-1/message_templates');
    expect(sentJson()).toEqual({
      name: 'wa_20261220_k3x9ab',
      language: 'he',
      category: 'MARKETING',
      parameter_format: 'positional',
      components: [
        { type: 'HEADER', format: 'IMAGE', example: { header_handle: ['4::aW'] } },
        { type: 'BODY', text: 'היי {{1}}, יש ספר חדש', example: { body_text: [['דנה']] } },
        FOOTER,
        {
          type: 'BUTTONS',
          buttons: [
            { type: 'URL', text: 'לספר', url: 'https://www.kidcode.org.il/' },
            { type: 'QUICK_REPLY', text: 'הסרה מרשימה' },
          ],
        },
      ],
    });
  });

  it('has no example without a name, no header without an image, and always the footer and the opt-out button', async () => {
    const { api, sentJson } = setup([{ status: 'PENDING' }]);
    await api.create({ name: 'n', metaBody: 'טקסט', usesName: false, exampleName: 'דנה', button: null, headerHandle: null });

    expect(sentJson().components).toEqual([
      { type: 'BODY', text: 'טקסט' },
      FOOTER,
      { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'הסרה מרשימה' }] },
    ]);
  });
});

describe('TemplateApi.list', () => {
  const item = (name: string, extra: object = {}) => ({ name, language: 'he', status: 'APPROVED', ...extra });

  it('maps templates and treats a NONE rejection reason as no reason', async () => {
    const { api } = setup([
      { data: [item('a', { rejected_reason: 'NONE' }), item('b', { status: 'REJECTED', rejected_reason: 'ABUSIVE_CONTENT' })] },
    ]);
    expect(await api.list()).toEqual([
      { name: 'a', language: 'he', status: 'APPROVED', rejectedReason: null },
      { name: 'b', language: 'he', status: 'REJECTED', rejectedReason: 'ABUSIVE_CONTENT' },
    ]);
  });

  it('follows the cursor while there is a next page', async () => {
    const { api, fetchImpl } = setup([
      { data: [item('a')], paging: { cursors: { after: 'c1' }, next: 'https://x' } },
      { data: [item('b')], paging: { cursors: { after: 'c2' } } },
    ]);
    expect((await api.list()).map((t) => t.name)).toEqual(['a', 'b']);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(new URL(fetchImpl.mock.calls[1][0]).searchParams.get('after')).toBe('c1');
  });

  it('rejects an answer whose data is not a list, instead of reading it as empty', async () => {
    for (const answer of [{}, { data: 'x' }, { data: null }, { data: {} }]) {
      await expect(setup([answer]).api.list()).rejects.toThrow('Meta sent an unreadable template list');
    }
  });

  it('stops after 10 pages', async () => {
    const page = { data: [item('a')], paging: { cursors: { after: 'c' }, next: 'https://x' } };
    const { api, fetchImpl } = setup(Array.from({ length: 12 }, () => page));
    await api.list();
    expect(fetchImpl).toHaveBeenCalledTimes(10);
  });
});

describe('TemplateApi.uploadImage', () => {
  const image = { bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' as const };

  it('opens a session, then posts the bytes with OAuth auth and returns the handle', async () => {
    const { api, fetchImpl } = setup([{ id: 'upload:abc' }, { h: '4::handle' }]);
    expect(await api.uploadImage(image)).toBe('4::handle');

    const [openUrl, openInit] = fetchImpl.mock.calls[0];
    const open = new URL(openUrl);
    expect(open.pathname).toBe('/v23.0/app-1/uploads');
    expect(open.searchParams.get('file_length')).toBe('3');
    expect(open.searchParams.get('file_type')).toBe('image/png');
    expect(open.searchParams.get('file_name')).toBeTruthy();
    expect(openInit.headers.Authorization).toBe(`Bearer ${TOKEN}`);

    const [sendUrl, sendInit] = fetchImpl.mock.calls[1];
    expect(new URL(sendUrl).pathname).toBe('/v23.0/upload:abc');
    expect(sendInit.headers).toEqual({ file_offset: '0', Authorization: `OAuth ${TOKEN}` });
    expect(sendInit.body).toBe(image.bytes);
  });

  it('uses the 30-second timeout for both upload calls', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const { api } = setup([{ id: 'upload:abc' }, { h: 'h' }]);
    await api.uploadImage(image);
    expect(timeout.mock.calls.map((call) => call[0])).toEqual([30_000, 30_000]);
    timeout.mockRestore();
  });

  it('puts the token in no request address', async () => {
    const { api, fetchImpl } = setup([{ id: 'upload:abc' }, { h: 'h' }]);
    await api.uploadImage(image);
    for (const call of fetchImpl.mock.calls) expect(call[0]).not.toContain(TOKEN);
  });

  it('refuses without an app id, and when Meta gives no session or handle', async () => {
    await expect(setup([], null).api.uploadImage(image)).rejects.toThrow();
    await expect(setup([{}]).api.uploadImage(image)).rejects.toThrow();
    await expect(setup([{ id: 'u' }, {}]).api.uploadImage(image)).rejects.toThrow();
  });
});
