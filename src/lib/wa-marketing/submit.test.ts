import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import { WhatsAppSendError } from '@/lib/whatsapp/graph';
import type { TemplateApi } from '@/lib/whatsapp/template-api';
import { listMessages, setMessageStatus } from './messages';
import { submitMessage } from './submit';

const DRAFT = { title: 'ספר חדש', body: 'היי «שם פרטי», יש ספר חדש', buttonLabel: 'לספר', buttonUrl: 'https://www.kidcode.org.il/' };
const IMAGE = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 1]), mimeType: 'image/jpeg' as const };
const NOW = new Date('2026-12-20T09:00:00Z');
const UNKNOWN = 'לא ברור אם ההודעה הגיעה ל-Meta. רעננו את הדף בעוד כמה דקות.';

describe('submitMessage', () => {
  const api = { list: vi.fn(), create: vi.fn(), uploadImage: vi.fn() };
  const store = vi.fn();
  const deps = () => ({ api: api as unknown as TemplateApi, storeImage: store, now: () => NOW });
  const input = (extra: object = {}) => ({ draft: DRAFT, image: null, replacesId: null, ...extra });

  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
    api.list.mockReset().mockResolvedValue([]);
    api.create.mockReset().mockResolvedValue({ status: 'PENDING' });
    api.uploadImage.mockReset().mockResolvedValue('4::handle');
    store.mockReset().mockResolvedValue('https://blob.example.test/wa-messages/x.jpg');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('stores the draft, calls Meta and marks it pending', async () => {
    const result = await submitMessage(input(), deps());
    expect(result).toEqual({ ok: true, id: expect.any(Number) });
    expect(api.create).toHaveBeenCalledWith({
      name: expect.stringMatching(/^wa_20261220_[a-z0-9]{6}$/),
      metaBody: 'היי {{1}}, יש ספר חדש',
      usesName: true,
      button: { label: 'לספר', url: 'https://www.kidcode.org.il/' },
      headerHandle: null,
    });
    expect(await listMessages()).toMatchObject([{ status: 'pending', statusNote: '', imageUrl: null }]);
    expect(api.uploadImage).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
  });

  it('with an image: stores it, uploads it to Meta and sends the handle', async () => {
    await submitMessage(input({ image: IMAGE }), deps());
    expect(store).toHaveBeenCalledWith(IMAGE, expect.stringMatching(/^wa_/));
    expect(api.uploadImage).toHaveBeenCalledWith(IMAGE);
    expect(api.create.mock.calls[0][0].headerHandle).toBe('4::handle');
    expect((await listMessages())[0].imageUrl).toBe('https://blob.example.test/wa-messages/x.jpg');
  });

  it('uses the status Meta answers with', async () => {
    api.create.mockResolvedValue({ status: 'APPROVED' });
    await submitMessage(input(), deps());
    expect((await listMessages())[0].status).toBe('approved');
  });

  it('a draft with a problem stores nothing and calls nobody', async () => {
    const result = await submitMessage(input({ draft: { ...DRAFT, body: '' }, image: IMAGE }), deps());
    expect(result).toEqual({ ok: false, problems: [{ field: 'body', text: 'צריך לכתוב את ההודעה.' }] });
    expect(await listMessages()).toEqual([]);
    expect(api.create).not.toHaveBeenCalled();
    expect(api.uploadImage).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
  });

  it('refuses a text that matches a message already sent, but not one that is only a draft', async () => {
    await submitMessage(input(), deps());
    const again = await submitMessage(input(), deps());
    expect(again).toMatchObject({ ok: false, problems: [{ field: 'body' }] });

    const [first] = await listMessages();
    await setMessageStatus(first.id, 'draft', 'x');
    expect(await submitMessage(input(), deps())).toMatchObject({ ok: true });
  });

  it('syncs first, and carries on when the sync fails', async () => {
    api.list.mockRejectedValue(new Error('down'));
    expect(await submitMessage(input(), deps())).toMatchObject({ ok: true });
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it('a sync that shows the text was sent by now makes it a duplicate', async () => {
    const first = await submitMessage(input(), deps());
    if (!first.ok) throw new Error('setup failed');
    await setMessageStatus(first.id, 'draft', '');
    api.list.mockImplementation(async () => [{ name: (await listMessages())[0].name, language: 'he', status: 'PENDING', rejectedReason: null }]);
    expect(await submitMessage(input(), deps())).toMatchObject({ ok: false, problems: [{ field: 'body' }] });
  });

  it('stores the draft before calling Meta, and keeps it with the reason when Meta refuses', async () => {
    api.create.mockImplementation(async () => {
      expect(await listMessages()).toMatchObject([{ status: 'draft' }]);
      throw new WhatsAppSendError('x', 100, 'הטקסט מפר את המדיניות');
    });
    expect(await submitMessage(input(), deps())).toEqual({ ok: false, metaError: 'הטקסט מפר את המדיניות' });
    expect((await listMessages())[0]).toMatchObject({ status: 'draft', statusNote: 'הטקסט מפר את המדיניות' });
  });

  it('says the code when Meta gives no text of its own, and redacts text that holds a number', async () => {
    api.create.mockRejectedValueOnce(new WhatsAppSendError('x', 100, null));
    expect(await submitMessage(input(), deps())).toEqual({ ok: false, metaError: 'Meta לא קיבלה את ההודעה (קוד 100).' });

    api.create.mockRejectedValueOnce(new WhatsAppSendError('x', 100, 'בעיה עם 0501234567'));
    expect(await submitMessage(input({ draft: { ...DRAFT, body: 'אחר «שם פרטי» ממש' } }), deps())).toEqual({
      ok: false,
      metaError: 'בעיה עם [number]',
    });
  });

  it('an error without a Meta code, from fetch or a missing token, leaves the unknown-outcome note', async () => {
    api.create.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await submitMessage(input(), deps())).toEqual({ ok: false, metaError: UNKNOWN });

    api.create.mockRejectedValueOnce(new WhatsAppSendError('no token', null));
    expect(await submitMessage(input({ draft: { ...DRAFT, body: 'אחר «שם פרטי» ממש' } }), deps())).toEqual({
      ok: false,
      metaError: UNKNOWN,
    });
    expect(await listMessages()).toMatchObject([{ status: 'draft', statusNote: UNKNOWN }, { status: 'draft', statusNote: UNKNOWN }]);
  });

  it('a failed image upload to Meta is handled like a refused creation', async () => {
    api.uploadImage.mockRejectedValue(new WhatsAppSendError('x', 100, 'התמונה לא תקינה'));
    expect(await submitMessage(input({ image: IMAGE }), deps())).toEqual({ ok: false, metaError: 'התמונה לא תקינה' });
    expect(api.create).not.toHaveBeenCalled();
    expect(await listMessages()).toMatchObject([{ status: 'draft', statusNote: 'התמונה לא תקינה' }]);
  });

  it('when our own storage of the image fails, no draft is stored', async () => {
    store.mockRejectedValue(new Error('blob down'));
    expect(await submitMessage(input({ image: IMAGE }), deps())).toEqual({
      ok: false,
      problems: [{ field: 'image', text: 'לא הצלחנו לשמור את התמונה. נסו שוב.' }],
    });
    expect(await listMessages()).toEqual([]);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('sending a fixed draft again removes the old draft row', async () => {
    api.create.mockRejectedValueOnce(new WhatsAppSendError('x', 100, 'בעיה'));
    await submitMessage(input(), deps());
    const [old] = await listMessages();

    const result = await submitMessage(input({ replacesId: old.id }), deps());
    expect(result).toMatchObject({ ok: true });
    const rows = await listMessages();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).not.toBe(old.id);
  });

  it('never removes a message that reached Meta, even when it is named as the one replaced', async () => {
    const sent = await submitMessage(input(), deps());
    expect(sent.ok).toBe(true);
    const [reached] = await listMessages();

    const result = await submitMessage(input({ draft: { ...DRAFT, body: 'אחר «שם פרטי» ממש' }, replacesId: reached.id }), deps());
    expect(result).toMatchObject({ ok: true });
    expect((await listMessages()).map((m) => m.id)).toContain(reached.id);
  });
});
