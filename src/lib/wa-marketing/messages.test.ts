import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import type { MetaTemplate } from '@/lib/whatsapp/template-api';
import { NOT_SENT_NOTE, UNKNOWN_OUTCOME_NOTE } from './message-notes';
import { listMessages, syncMessages } from './messages';
import { setMessageStatus } from '@/test/wa-messages';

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
  const draft = async (name: string) => {
    const rows = await sql`
      INSERT INTO wa_templates (name, title, body, uses_name, status) VALUES (${name}, 'ספר חדש', 'b', false, 'draft')
      RETURNING id`;
    return Number(rows[0].id);
  };

  const longAgo = () => sql`UPDATE wa_templates SET updated_at = now() - interval '16 minutes'`;

  it('lists a message with numeric ids, its button, its picture and its times', async () => {
    const fixed = await draft('wa_0');
    await sql`
      INSERT INTO wa_templates (name, title, body, uses_name, image_url, button_label, button_url, status, status_note, fixes_id)
      VALUES ('wa_1', 'ספר', 'היי', false, 'https://blob.example.test/a.png', 'לספר', 'https://www.kidcode.org.il/', 'rejected', 'X', ${fixed})`;
    expect((await listMessages())[0]).toEqual({
      id: expect.any(Number),
      name: 'wa_1',
      title: 'ספר',
      body: 'היי',
      imageUrl: 'https://blob.example.test/a.png',
      button: { label: 'לספר', url: 'https://www.kidcode.org.il/' },
      status: 'rejected',
      statusNote: 'X',
      fixesId: fixed,
      revision: 1,
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
  });

  it('has no button when nothing is written for one', async () => {
    await draft('wa_1');
    expect((await listMessages())[0].button).toBeNull();
  });

  it('lists newest first', async () => {
    const first = await draft('wa_1');
    const second = await draft('wa_2');
    await sql`UPDATE wa_templates SET created_at = now() - interval '1 day' WHERE id = ${first}`;
    expect((await listMessages()).map((m) => m.id)).toEqual([second, first]);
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
    await longAgo();
    await syncMessages(listing(meta('wa_1', 'APPROVED', null, 'en')));
    expect((await listMessages())[0].status).toBe('unavailable');
  });

  it('a sent message Meta no longer lists becomes unavailable; a draft stays a draft', async () => {
    const sent = await draft('wa_sent');
    await setMessageStatus(sent, 'approved', '');
    await draft('wa_draft');
    await longAgo();
    await syncMessages(listing());
    const byName = Object.fromEntries((await listMessages()).map((m) => [m.name, m.status]));
    expect(byName).toEqual({ wa_sent: 'unavailable', wa_draft: 'draft' });
  });

  it('a message that was just sent may not be on the list of Meta yet', async () => {
    await setMessageStatus(await draft('wa_1'), 'pending', '');
    await syncMessages(listing());
    expect(await listMessages()).toMatchObject([{ status: 'pending', statusNote: '' }]);
  });

  it('a late answer of Meta changes nothing in a message that moved on meanwhile', async () => {
    const id = await draft('wa_old');
    await setMessageStatus(id, 'draft', UNKNOWN_OUTCOME_NOTE);
    await longAgo();
    await syncMessages({
      list: async () => {
        await sql`UPDATE wa_templates SET name = 'wa_new', status = 'pending', status_note = ''`;
        return [];
      },
    });
    expect(await listMessages()).toMatchObject([{ status: 'pending', statusNote: '' }]);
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

  it('a creation nobody heard from is settled after 15 minutes: Meta does not have it, so it is a draft again', async () => {
    const id = await draft('wa_1');
    await setMessageStatus(id, 'draft', UNKNOWN_OUTCOME_NOTE);
    const note = async () => (await listMessages())[0].statusNote;
    await syncMessages(listing());
    expect(await note()).toBe(UNKNOWN_OUTCOME_NOTE);

    await sql`UPDATE wa_templates SET updated_at = now() - interval '14 minutes'`;
    await syncMessages(listing());
    expect(await note()).toBe(UNKNOWN_OUTCOME_NOTE);

    await sql`UPDATE wa_templates SET updated_at = now() - interval '16 minutes'`;
    await syncMessages(listing());
    expect(await listMessages()).toMatchObject([{ status: 'draft', statusNote: NOT_SENT_NOTE }]);
  });
});
