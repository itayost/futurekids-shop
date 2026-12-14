import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import { WhatsAppSendError, WhatsAppTokenError } from '@/lib/whatsapp/graph';
import type { TemplateApi } from '@/lib/whatsapp/template-api';
import { NOT_SENT_NOTE, UNKNOWN_OUTCOME_NOTE, listMessages, setMessageStatus, syncMessages } from './messages';
import { submitMessage } from './submit';

const DRAFT = { title: 'ספר חדש', body: 'היי «שם פרטי», יש ספר חדש', buttonLabel: 'לספר', buttonUrl: 'https://www.kidcode.org.il/' };
const IMAGE = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 1]), mimeType: 'image/jpeg' as const };
const NOW = new Date('2026-12-20T09:00:00Z');
const UNKNOWN = 'לא ברור אם ההודעה הגיעה ל-Meta. רעננו את הדף בעוד כמה דקות.';
const NOT_SENT = 'ההודעה לא נשלחה ל-Meta. נסו שוב בעוד כמה דקות.';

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
    vi.spyOn(console, 'error').mockImplementation(() => {}).mockClear();
  });

  it('stores the draft, calls Meta and marks it pending', async () => {
    const result = await submitMessage(input(), deps());
    expect(result).toEqual({ ok: true, id: expect.any(Number) });
    expect(api.create).toHaveBeenCalledWith({
      name: expect.stringMatching(/^wa_20261220_[a-z0-9]{6}$/),
      metaBody: 'היי {{1}}, יש ספר חדש',
      usesName: true,
      exampleName: 'דנה',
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

  it('keeps the note texts in constants', () => {
    expect(UNKNOWN_OUTCOME_NOTE).toBe(UNKNOWN);
    expect(NOT_SENT_NOTE).toBe(NOT_SENT);
  });

  it('logs a refusal and a timeout once each, with no token, phone or email', async () => {
    const log = vi.mocked(console.error);
    api.create.mockRejectedValueOnce(new WhatsAppSendError('failed for 0501234567 dana@example.test', 100, 'x'));
    await submitMessage(input(), deps());
    api.create.mockRejectedValueOnce(new TypeError('fetch failed for dana@example.test'));
    await submitMessage(input({ draft: { ...DRAFT, body: 'אחר «שם פרטי» ממש' } }), deps());

    const lines = log.mock.calls.filter((call) => call[0] === 'WhatsApp message submit failed:');
    expect(lines).toHaveLength(2);
    const text = JSON.stringify(lines);
    expect(text).not.toMatch(/0501234567|dana@example\.test/);
  });

  it('a creation that timed out keeps its draft after a resend; a later sync turns it pending', async () => {
    api.create.mockRejectedValueOnce(new TypeError('fetch failed'));
    await submitMessage(input(), deps());
    const [old] = await listMessages();

    const result = await submitMessage(input({ draft: { ...DRAFT, body: 'אחר «שם פרטי» ממש' }, replacesId: old.id }), deps());
    expect(result).toMatchObject({ ok: true });
    expect(await listMessages()).toHaveLength(2);

    await syncMessages({ list: async () => [{ name: old.name, language: 'he', status: 'PENDING', rejectedReason: null }] });
    expect((await listMessages()).find((m) => m.id === old.id)).toMatchObject({ status: 'pending', statusNote: '' });
  });

  it('an upload that fails without a code never reached creation: says so, and the resend removes the draft', async () => {
    api.uploadImage.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await submitMessage(input({ image: IMAGE }), deps())).toEqual({ ok: false, metaError: NOT_SENT });
    expect(api.create).not.toHaveBeenCalled();
    const [old] = await listMessages();
    expect(old.statusNote).toBe(NOT_SENT);

    const result = await submitMessage(input({ replacesId: old.id }), deps());
    expect(result).toMatchObject({ ok: true });
    expect((await listMessages()).map((m) => m.id)).not.toContain(old.id);
  });

  it('a missing token, in the upload or in the creation, says the message was not sent', async () => {
    api.create.mockRejectedValueOnce(new WhatsAppTokenError('no token'));
    expect(await submitMessage(input(), deps())).toEqual({ ok: false, metaError: NOT_SENT });

    api.uploadImage.mockRejectedValueOnce(new WhatsAppTokenError('no token'));
    expect(await submitMessage(input({ image: IMAGE, draft: { ...DRAFT, body: 'אחר «שם פרטי» ממש' } }), deps())).toEqual({
      ok: false,
      metaError: NOT_SENT,
    });
  });

  it('an unknown status word at creation is stored as pending', async () => {
    api.create.mockResolvedValue({ status: 'SOMETHING_NEW' });
    await submitMessage(input(), deps());
    expect(await listMessages()).toMatchObject([{ status: 'pending', statusNote: '' }]);
  });

  it('when Meta has the message and removing the old draft fails, logs it and still succeeds', async () => {
    api.create.mockRejectedValueOnce(new WhatsAppSendError('x', 100, 'בעיה'));
    await submitMessage(input(), deps());
    const [old] = await listMessages();

    const real = db.current!;
    db.current = { ...real, sql: (s: TemplateStringsArray, ...v: unknown[]) => (s.join('').includes('DELETE') ? Promise.reject(new Error('db down')) : real.sql(s, ...v)) } as typeof real;
    try {
      const result = await submitMessage(input({ replacesId: old.id }), deps());
      expect(result).toMatchObject({ ok: true });
    } finally {
      db.current = real;
    }
    expect(console.error).toHaveBeenCalledWith('WhatsApp old draft removal failed:', 'db down');
  });

  it('logs a storage failure itself', async () => {
    store.mockRejectedValue(new Error('blob down'));
    await submitMessage(input({ image: IMAGE }), deps());
    expect(console.error).toHaveBeenCalledWith('WhatsApp image storage failed:', 'blob down');
  });

  it('marks the draft uncertain before Meta is called', async () => {
    let seen: unknown;
    api.create.mockImplementationOnce(async () => {
      seen = (await listMessages())[0];
      return { status: 'PENDING' };
    });
    await submitMessage(input(), deps());
    expect(seen).toMatchObject({ status: 'draft', statusNote: UNKNOWN });
    expect(await listMessages()).toMatchObject([{ status: 'pending', statusNote: '' }]);
  });

  it('a run that dies during creation keeps its row when a resend names it', async () => {
    api.create.mockImplementationOnce(() => new Promise(() => {}));
    void submitMessage(input(), deps());
    await vi.waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    const [hung] = await listMessages();
    expect(hung).toMatchObject({ status: 'draft', statusNote: UNKNOWN });

    const result = await submitMessage(input({ replacesId: hung.id }), deps());
    expect(result).toMatchObject({ ok: true });
    expect((await listMessages()).map((m) => m.id)).toContain(hung.id);
    expect(await listMessages()).toHaveLength(2);
  });

  it('when the uncertain mark cannot be written, Meta is not called and the ending is not sent', async () => {
    const real = db.current!;
    let failed = false;
    db.current = {
      ...real,
      sql: (s: TemplateStringsArray, ...v: unknown[]) => {
        if (!failed && s.join('').includes('UPDATE')) {
          failed = true;
          return Promise.reject(new Error('db down'));
        }
        return real.sql(s, ...v);
      },
    } as typeof real;
    try {
      expect(await submitMessage(input(), deps())).toEqual({ ok: false, metaError: NOT_SENT });
    } finally {
      db.current = real;
    }
    expect(api.create).not.toHaveBeenCalled();
    expect(await listMessages()).toMatchObject([{ status: 'draft', statusNote: NOT_SENT }]);
  });
});
