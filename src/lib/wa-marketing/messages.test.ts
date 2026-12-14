import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import type { MetaTemplate } from '@/lib/whatsapp/template-api';
import { UNKNOWN_OUTCOME_NOTE, deleteDraft, insertDraft, listMessages, setMessageStatus, syncMessages } from './messages';

const DRAFT = { title: 'ספר חדש', body: 'היי «שם פרטי», יש ספר חדש', buttonLabel: 'לספר', buttonUrl: 'https://www.kidcode.org.il/' };

const meta = (name: string, status: string, rejectedReason: string | null = null, language = 'he'): MetaTemplate => ({
  name,
  language,
  status,
  rejectedReason,
});
const listing = (...templates: MetaTemplate[]) => ({ list: async () => templates });

describe('wa_templates store', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v);
  const draft = (name: string, extra: Partial<typeof DRAFT> = {}) =>
    insertDraft({ name, draft: { ...DRAFT, ...extra }, imageUrl: null });

  it('stores a draft and lists it with a numeric id, the button and no note', async () => {
    const id = await insertDraft({ name: 'wa_1', draft: DRAFT, imageUrl: 'https://blob.example.test/a.png' });
    expect(typeof id).toBe('number');
    expect(await listMessages()).toEqual([
      {
        id,
        name: 'wa_1',
        title: 'ספר חדש',
        body: DRAFT.body,
        imageUrl: 'https://blob.example.test/a.png',
        button: { label: 'לספר', url: 'https://www.kidcode.org.il/' },
        status: 'draft',
        statusNote: '',
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      },
    ]);
    expect(await sql`SELECT uses_name FROM wa_templates`).toEqual([{ uses_name: true }]);
  });

  it('stores no button when the draft has none', async () => {
    await draft('wa_1', { buttonLabel: '', buttonUrl: '' });
    expect((await listMessages())[0].button).toBeNull();
  });

  it('lists newest first', async () => {
    const first = await draft('wa_1');
    const second = await draft('wa_2');
    await sql`UPDATE wa_templates SET created_at = now() - interval '1 day' WHERE id = ${first}`;
    expect((await listMessages()).map((m) => m.id)).toEqual([second, first]);
  });

  it('sets a status and note by id', async () => {
    const id = await draft('wa_1');
    await setMessageStatus(id, 'rejected', 'סיבה');
    expect(await listMessages()).toMatchObject([{ status: 'rejected', statusNote: 'סיבה' }]);
  });

  it('deletes a draft but never a message that has reached Meta', async () => {
    const kept = await draft('wa_1');
    const removed = await draft('wa_2');
    await setMessageStatus(kept, 'pending', '');
    await deleteDraft(kept);
    await deleteDraft(removed);
    expect((await listMessages()).map((m) => m.id)).toEqual([kept]);
  });

  it('maps Meta statuses and matches Hebrew templates by name', async () => {
    const names = ['ok', 'wait', 'appeal', 'no', 'paused', 'disabled', 'odd'];
    for (const name of names) {
      const id = await draft(name);
      await setMessageStatus(id, 'pending', '');
    }
    await syncMessages(
      listing(
        meta('ok', 'APPROVED'),
        meta('wait', 'PENDING'),
        meta('appeal', 'IN_APPEAL'),
        meta('no', 'REJECTED', 'ABUSIVE_CONTENT'),
        meta('paused', 'PAUSED'),
        meta('disabled', 'DISABLED'),
        meta('odd', 'BRAND_NEW_STATE'),
      ),
    );
    const byName = Object.fromEntries((await listMessages()).map((m) => [m.name, [m.status, m.statusNote]]));
    expect(byName).toEqual({
      ok: ['approved', ''],
      wait: ['pending', ''],
      appeal: ['pending', ''],
      no: ['rejected', 'ABUSIVE_CONTENT'],
      paused: ['unavailable', 'PAUSED'],
      disabled: ['unavailable', 'DISABLED'],
      odd: ['unavailable', 'BRAND_NEW_STATE'],
    });
  });

  it('ignores a listing in another language under the same name', async () => {
    const id = await draft('wa_1');
    await setMessageStatus(id, 'pending', '');
    await syncMessages(listing(meta('wa_1', 'APPROVED', null, 'en')));
    expect((await listMessages())[0].status).toBe('unavailable');
  });

  it('a sent message Meta no longer lists becomes unavailable; a draft stays a draft', async () => {
    const sent = await draft('wa_sent');
    await setMessageStatus(sent, 'approved', '');
    await draft('wa_draft');
    await syncMessages(listing());
    const byName = Object.fromEntries((await listMessages()).map((m) => [m.name, m.status]));
    expect(byName).toEqual({ wa_sent: 'unavailable', wa_draft: 'draft' });
  });

  it('never imports templates written elsewhere', async () => {
    await syncMessages({ list: async () => [meta('kidcode_cart_reminder', 'APPROVED')] });
    expect(await listMessages()).toEqual([]);
  });

  it('a draft whose creation timed out turns pending when Meta turns out to have it', async () => {
    const id = await draft('wa_1');
    await setMessageStatus(id, 'draft', 'לא ברור אם ההודעה הגיעה ל-Meta. רעננו את הדף בעוד כמה דקות.');
    await syncMessages(listing(meta('wa_1', 'PENDING')));
    expect(await listMessages()).toMatchObject([{ status: 'pending', statusNote: '' }]);
  });

  it('leaves a failing listing alone: the error reaches the caller and nothing changes', async () => {
    const id = await draft('wa_1');
    await setMessageStatus(id, 'approved', '');
    await expect(syncMessages({ list: async () => Promise.reject(new Error('down')) })).rejects.toThrow('down');
    expect((await listMessages())[0].status).toBe('approved');
  });

  it('does not touch a message created while Meta was being asked', async () => {
    const old = await draft('wa_old');
    await setMessageStatus(old, 'approved', '');
    await syncMessages({
      list: async () => {
        const fresh = await draft('wa_fresh');
        await setMessageStatus(fresh, 'pending', '');
        return [meta('wa_old', 'APPROVED')];
      },
    });
    const byName = Object.fromEntries((await listMessages()).map((m) => [m.name, m.status]));
    expect(byName).toEqual({ wa_old: 'approved', wa_fresh: 'pending' });
  });

  it('never deletes a draft whose note says nobody knows if it reached Meta', async () => {
    const unknown = await draft('wa_1');
    const known = await draft('wa_2');
    await setMessageStatus(unknown, 'draft', UNKNOWN_OUTCOME_NOTE);
    await setMessageStatus(known, 'draft', 'Meta refused');
    await deleteDraft(unknown);
    await deleteDraft(known);
    expect((await listMessages()).map((m) => m.id)).toEqual([unknown]);
  });
});
