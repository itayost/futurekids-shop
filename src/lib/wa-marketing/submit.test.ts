import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
  /** Rejects the next statement that contains this text. */
  failOnce: null as string | null,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => {
    if (db.failOnce !== null && s.join('?').includes(db.failOnce)) {
      db.failOnce = null;
      return Promise.reject(new Error('db down'));
    }
    return db.current!.sql(s, ...v);
  },
}));

import { WhatsAppSendError, WhatsAppTokenError } from '@/lib/whatsapp/graph';
import type { TemplateApi } from '@/lib/whatsapp/template-api';
import { saveDraft } from './drafts';
import { NOT_SENT_NOTE, UNKNOWN_OUTCOME_NOTE } from './message-notes';
import { listMessages, syncMessages } from './messages';
import { setMessageStatus } from '@/test/wa-messages';
import { submitDraft } from './submit';

const DRAFT = { title: 'ספר חדש', body: 'היי «שם פרטי», יש ספר חדש', buttonLabel: 'לספר', buttonUrl: 'https://www.kidcode.org.il/' };
const OTHER = { ...DRAFT, body: 'אחר «שם פרטי» ממש' };
const IMAGE = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 1]), mimeType: 'image/jpeg' as const };
const IMAGE_URL = 'https://blob.example.test/wa-messages/x.jpg';
const NOW = new Date('2026-12-20T09:00:00Z');

describe('submitDraft', () => {
  const api = { list: vi.fn(), create: vi.fn(), uploadImage: vi.fn() };
  const loadImage = vi.fn();
  const submit = (id: number, revision = 1) => submitDraft({ id, revision }, { api: api as unknown as TemplateApi, loadImage, now: () => NOW });
  const save = async (draft = DRAFT, imageUrl: string | null = null) =>
    (await saveDraft({ id: null, revision: null, editor: crypto.randomUUID(), draft, imageUrl, fixesId: null }))!.id;
  const only = async () => {
    const list = await listMessages();
    expect(list).toHaveLength(1);
    return list[0];
  };

  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    db.failOnce = null;
    await db.current!.clear();
    api.list.mockReset().mockResolvedValue([]);
    api.create.mockReset().mockResolvedValue({ status: 'PENDING' });
    api.uploadImage.mockReset().mockResolvedValue('4::handle');
    loadImage.mockReset().mockResolvedValue(IMAGE);
    vi.spyOn(console, 'error').mockImplementation(() => {}).mockClear();
  });

  it('gives Meta the saved draft, and the same row is pending', async () => {
    const id = await save();
    expect(await submit(id)).toEqual({ ok: true });
    expect(api.create).toHaveBeenCalledWith({
      name: expect.stringMatching(/^wa_20261220_[a-z0-9]{6}$/),
      metaBody: 'היי {{1}}, יש ספר חדש',
      usesName: true,
      exampleName: 'דנה',
      button: { label: 'לספר', url: 'https://www.kidcode.org.il/' },
      headerHandle: null,
    });
    expect(await only()).toMatchObject({ id, name: api.create.mock.calls[0][0].name, status: 'pending', statusNote: '' });
    expect(loadImage).not.toHaveBeenCalled();
  });

  it('with a picture: reads the stored one, uploads it to Meta and sends the handle', async () => {
    const id = await save(DRAFT, IMAGE_URL);
    await submit(id);
    expect(loadImage).toHaveBeenCalledWith(IMAGE_URL);
    expect(api.uploadImage).toHaveBeenCalledWith(IMAGE);
    expect(api.create.mock.calls[0][0].headerHandle).toBe('4::handle');
    expect((await only()).imageUrl).toBe(IMAGE_URL);
  });

  it('sends no button when the draft has none', async () => {
    await submit(await save({ ...DRAFT, buttonLabel: '', buttonUrl: '' }));
    expect(api.create.mock.calls[0][0].button).toBeNull();
  });

  it.each([
    ['APPROVED', 'approved'],
    ['SOMETHING_NEW', 'pending'],
  ])('stores the status Meta answers with: %s', async (word, status) => {
    api.create.mockResolvedValue({ status: word });
    await submit(await save());
    expect(await only()).toMatchObject({ status, statusNote: '' });
  });

  it('a draft with a problem stays a draft, and nobody is asked', async () => {
    const id = await save({ ...DRAFT, body: '' }, IMAGE_URL);
    expect(await submit(id)).toEqual({ ok: false, problems: [{ field: 'body', text: 'צריך לכתוב את ההודעה.' }] });
    expect(await only()).toMatchObject({ status: 'draft', statusNote: '' });
    expect(api.create).not.toHaveBeenCalled();
    expect(loadImage).not.toHaveBeenCalled();
  });

  it('refuses a text that matches a message already sent, but not one that is only a draft', async () => {
    await save();
    const first = await save();
    expect(await submit(first)).toEqual({ ok: true });
    expect(await submit(await save())).toMatchObject({ ok: false, problems: [{ field: 'body' }] });
  });

  it('asks Meta first: a text that turns out to be there already is a duplicate', async () => {
    const lost = await save();
    const { name } = await only();
    api.list.mockResolvedValue([{ name, language: 'he', status: 'PENDING', rejectedReason: null }]);
    expect(await submit(await save())).toMatchObject({ ok: false, problems: [{ field: 'body' }] });
    expect((await listMessages()).find((m) => m.id === lost)?.status).toBe('pending');
  });

  it('carries on when Meta cannot be asked first', async () => {
    api.list.mockRejectedValue(new Error('down'));
    expect(await submit(await save())).toEqual({ ok: true });
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  describe('a message that is no longer a draft', () => {
    it.each([
      ['reached Meta', 'pending', ''],
      ['may have reached Meta', 'draft', UNKNOWN_OUTCOME_NOTE],
    ] as const)('is not sent again when it %s', async (_name, status, note) => {
      const id = await save();
      await setMessageStatus(id, status, note);
      expect(await submit(id)).toEqual({ ok: false, gone: true });
      expect(api.create).not.toHaveBeenCalled();
    });

    it('is not sent when it was removed', async () => {
      expect(await submit(999)).toEqual({ ok: false, gone: true });
    });

    it('is not sent when it is not the text she sees: another screen changed it', async () => {
      const id = await save();
      await saveDraft({ id, revision: 1, editor: 'computer', draft: OTHER, imageUrl: null, fixesId: null });
      expect(await submit(id, 1)).toEqual({ ok: false, gone: true });
      expect(api.create).not.toHaveBeenCalled();
      expect(await submit(id, 2)).toEqual({ ok: true });
    });

    it('is not sent when its text changes while the picture goes up, so Meta and the shop never hold two texts', async () => {
      const id = await save(DRAFT, IMAGE_URL);
      api.uploadImage.mockImplementationOnce(async () => {
        await saveDraft({ id, revision: 1, editor: 'phone', draft: OTHER, imageUrl: IMAGE_URL, fixesId: null });
        return '4::handle';
      });
      expect(await submit(id)).toEqual({ ok: false, gone: true });
      expect(api.create).not.toHaveBeenCalled();
      expect(await only()).toMatchObject({ status: 'draft', statusNote: '', body: OTHER.body });
    });

    it('two presses at once create it once', async () => {
      const id = await save();
      const results = await Promise.all([submit(id), submit(id)]);
      expect(api.create).toHaveBeenCalledTimes(1);
      expect(results).toContainEqual({ ok: true });
      expect(results).toContainEqual({ ok: false, gone: true });
      expect(await only()).toMatchObject({ status: 'pending' });
    });
  });

  describe('when it does not work', () => {
    it('keeps the draft with the reason when Meta refuses, and it can be sent again', async () => {
      const id = await save();
      api.create.mockRejectedValueOnce(new WhatsAppSendError('x', 100, 'הטקסט מפר את המדיניות'));
      expect(await submit(id)).toEqual({ ok: false, metaError: 'הטקסט מפר את המדיניות' });
      expect(await only()).toMatchObject({ id, status: 'draft', statusNote: 'הטקסט מפר את המדיניות' });
      const refusedName = (await only()).name;

      expect(await submit(id)).toEqual({ ok: true });
      expect(await only()).toMatchObject({ id, status: 'pending' });
      expect((await only()).name).not.toBe(refusedName);
    });

    it('says the code when Meta gives no text of its own, and redacts text that holds a number', async () => {
      const id = await save();
      api.create.mockRejectedValueOnce(new WhatsAppSendError('x', 100, null));
      expect(await submit(id)).toEqual({ ok: false, metaError: 'Meta לא קיבלה את ההודעה (קוד 100).' });
      api.create.mockRejectedValueOnce(new WhatsAppSendError('x', 100, 'בעיה עם 0501234567'));
      expect(await submit(id)).toEqual({ ok: false, metaError: 'בעיה עם [number]' });
    });

    it.each([
      ['fetch', new TypeError('fetch failed')],
      ['an answer without a code', new WhatsAppSendError('no answer', null)],
    ])('says nobody knows after a creation that ended in %s; a later look at Meta settles it', async (_name, error) => {
      const id = await save();
      api.create.mockRejectedValueOnce(error);
      expect(await submit(id)).toEqual({ ok: false, metaError: UNKNOWN_OUTCOME_NOTE });
      const { name, statusNote } = await only();
      expect(statusNote).toBe(UNKNOWN_OUTCOME_NOTE);

      await syncMessages({ list: async () => [{ name, language: 'he', status: 'PENDING', rejectedReason: null }] });
      expect(await only()).toMatchObject({ id, status: 'pending', statusNote: '' });
    });

    it('marks the draft uncertain before Meta is called', async () => {
      const id = await save();
      api.create.mockImplementationOnce(async () => {
        expect(await only()).toMatchObject({ status: 'draft', statusNote: UNKNOWN_OUTCOME_NOTE });
        return { status: 'PENDING' };
      });
      expect(await submit(id)).toEqual({ ok: true });
    });

    it('does not call Meta when that mark cannot be written, and says it was not sent', async () => {
      const id = await save();
      db.failOnce = 'SET name';
      expect(await submit(id)).toEqual({ ok: false, metaError: NOT_SENT_NOTE });
      expect(api.create).not.toHaveBeenCalled();
      expect(await only()).toMatchObject({ status: 'draft', statusNote: NOT_SENT_NOTE });
    });

    it('a refused picture is told like a refused message', async () => {
      const id = await save(DRAFT, IMAGE_URL);
      api.uploadImage.mockRejectedValue(new WhatsAppSendError('x', 100, 'התמונה לא תקינה'));
      expect(await submit(id)).toEqual({ ok: false, metaError: 'התמונה לא תקינה' });
      expect(api.create).not.toHaveBeenCalled();
      expect(await only()).toMatchObject({ status: 'draft', statusNote: 'התמונה לא תקינה' });
    });

    it('an upload that failed on the way never reached creation, and says so', async () => {
      const id = await save(DRAFT, IMAGE_URL);
      api.uploadImage.mockRejectedValueOnce(new TypeError('fetch failed'));
      expect(await submit(id)).toEqual({ ok: false, metaError: NOT_SENT_NOTE });
      expect(api.create).not.toHaveBeenCalled();
    });

    it('a missing token says the message was not sent', async () => {
      const id = await save();
      api.create.mockRejectedValueOnce(new WhatsAppTokenError('no token'));
      expect(await submit(id)).toEqual({ ok: false, metaError: NOT_SENT_NOTE });
      expect(await submit(id)).toEqual({ ok: true });
    });

    it('a stored picture that cannot be read is a problem of the picture', async () => {
      const id = await save(DRAFT, IMAGE_URL);
      loadImage.mockRejectedValue(new Error('gone'));
      expect(await submit(id)).toEqual({
        ok: false,
        problems: [{ field: 'image', text: 'לא הצלחנו לקרוא את התמונה. אפשר לבחור אותה שוב.' }],
      });
      expect(api.create).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledWith('WhatsApp stored image failed:', 'gone');
    });

    it('logs a refusal and a timeout once each, with no token, phone or email', async () => {
      api.create.mockRejectedValueOnce(new WhatsAppSendError('failed for 0501234567 dana@example.test', 100, 'x'));
      await submit(await save());
      api.create.mockRejectedValueOnce(new TypeError('fetch failed for dana@example.test'));
      await submit(await save(OTHER));

      const lines = vi.mocked(console.error).mock.calls.filter((call) => call[0] === 'WhatsApp message submit failed:');
      expect(lines).toHaveLength(2);
      expect(JSON.stringify(lines)).not.toMatch(/0501234567|dana@example\.test/);
    });
  });
});
