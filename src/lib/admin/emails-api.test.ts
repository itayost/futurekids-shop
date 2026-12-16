import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignedOutError } from './api';
import {
  fetchEmails,
  postCopy,
  postDraft,
  postResume,
  postSend,
  postStop,
  postTest,
  removeDraft,
} from './emails-api';

const reply = (status: number, body?: unknown) => {
  const text = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(status === 204 ? null : text, { status })));
};
const SEND = { audience: 'all', confirmedCount: 5, revision: 2, dryRun: false } as const;

afterEach(() => vi.unstubAllGlobals());

describe('answers that say it worked', () => {
  it('returns the body of a 200', async () => {
    reply(200, { cancelled: 3 });
    expect(await postStop(1)).toEqual({ cancelled: 3 });
  });

  it('returns the body of a 201', async () => {
    reply(201, { id: 9 });
    expect(await postCopy(1, 'tab')).toEqual({ id: 9 });
    reply(201, { ok: true });
    expect(await postSend(1, SEND)).toEqual({ ok: true });
  });

  it('reads a 204 without a body as a success', async () => {
    reply(204);
    const result = await removeDraft(1);
    expect('kind' in result).toBe(false);
  });

  it('reads a 200 that is empty, not JSON, or not an object as unclear', async () => {
    // Every route but the delete answers JSON: anything else is a proxy or a login page.
    reply(200, '');
    expect(await postResume(1)).toEqual({ kind: 'unclear' });
    reply(200, '<html>');
    expect(await postResume(1)).toEqual({ kind: 'unclear' });
    reply(200, 'null');
    expect(await postResume(1)).toEqual({ kind: 'unclear' });
    reply(200, '[1]');
    expect(await postResume(1)).toEqual({ kind: 'unclear' });
  });

  it('sends the test body and returns what came back', async () => {
    reply(200, { sentAt: 'now', tested: true });
    expect(await postTest(1, { to: 'a@b.c', revision: 1 })).toEqual({ sentAt: 'now', tested: true });
  });

  it('sends a draft as a form', async () => {
    reply(200, { id: 1, revision: 2 });
    expect(await postDraft(new FormData())).toEqual({ id: 1, revision: 2 });
  });
});

describe('answers that say no', () => {
  it('turns a 409 error into a refusal with the text', async () => {
    reply(409, { error: 'המייל כבר נשלח או נמחק.' });
    expect(await removeDraft(1)).toEqual({ kind: 'refused', text: 'המייל כבר נשלח או נמחק.' });
  });

  it('keeps the text when the refusal also lists problems', async () => {
    reply(409, { error: 'יש בנוסח דברים לתקן', problems: [{ field: 'subject', text: 'x' }] });
    expect(await postSend(1, SEND)).toEqual({ kind: 'refused', text: 'יש בנוסח דברים לתקן' });
  });

  it('hands the count of a 409 to the caller', async () => {
    reply(409, { count: 7 });
    expect(await postSend(1, SEND)).toEqual({ count: 7 });
  });

  it('throws SignedOutError on 401', async () => {
    reply(401, { error: 'x' });
    await expect(postStop(1)).rejects.toBeInstanceOf(SignedOutError);
  });

  it('is unclear on a server failure', async () => {
    reply(500, { error: 'שגיאה' });
    expect(await postSend(1, SEND)).toEqual({ kind: 'unclear' });
  });

  it('is unclear when the line drops', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await postSend(1, SEND)).toEqual({ kind: 'unclear' });
  });

  it('is unclear on a refusal that is not JSON', async () => {
    reply(409, '<html>');
    expect(await postResume(1)).toEqual({ kind: 'unclear' });
  });

  it('is unclear on a refusal without words', async () => {
    reply(409, {});
    expect(await postResume(1)).toEqual({ kind: 'unclear' });
  });
});

describe('reading the list', () => {
  it('throws when it does not load', async () => {
    reply(500, {});
    await expect(fetchEmails()).rejects.toThrow();
  });
});
