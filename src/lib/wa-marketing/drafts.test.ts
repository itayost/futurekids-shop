import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import { claimDraft, noteOnDraft, removeMessage, saveDraft, settleDraft, storedImageOf } from './drafts';
import { UNKNOWN_OUTCOME_NOTE } from './message-notes';
import { listMessages } from './messages';
import { setMessageStatus } from '@/test/wa-messages';

const DRAFT = { title: ' ספר חדש ', body: 'היי «שם פרטי», יש ספר חדש\n', buttonLabel: 'לספר', buttonUrl: 'https://www.kidcode.org.il/' };

describe('drafts of marketing messages', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v);
  // Every new draft is written on a screen of its own, unless a test says which.
  let screens = 0;
  const save = (extra: Partial<Parameters<typeof saveDraft>[0]> = {}) =>
    saveDraft({ id: null, revision: null, editor: `screen-${++screens}`, draft: DRAFT, imageUrl: null, fixesId: null, ...extra });
  const saved = async (extra: Parameters<typeof save>[0] = {}) => (await save(extra))!.id;
  const addCampaign = (id: number, dryRun: boolean, status = 'done') =>
    sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (${id}, ${status}, ${dryRun})`;

  describe('saving', () => {
    it('keeps a new draft under a name of its own', async () => {
      const first = await saved({ imageUrl: 'https://blob.example.test/a.png' });
      const second = await saved();
      const list = await listMessages();
      expect(list.map((m) => m.id)).toEqual([second, first]);
      expect(new Set(list.map((m) => m.name)).size).toBe(2);
      expect(list[1]).toMatchObject({
        title: 'ספר חדש',
        body: 'היי «שם פרטי», יש ספר חדש',
        imageUrl: 'https://blob.example.test/a.png',
        button: { label: 'לספר', url: 'https://www.kidcode.org.il/' },
        status: 'draft',
        statusNote: '',
        fixesId: null,
      });
    });

    it('keeps what is half written: no title, no text, a button without its link', async () => {
      await save({ draft: { title: '', body: '', buttonLabel: 'לספר', buttonUrl: '' } });
      expect(await listMessages()).toMatchObject([{ title: '', body: '', button: { label: 'לספר', url: '' } }]);
    });

    it('saving again writes over the same draft, and takes off an old refusal', async () => {
      const id = await saved({ imageUrl: 'https://blob.example.test/a.png' });
      await setMessageStatus(id, 'draft', 'Meta סירבה');
      await sql`UPDATE wa_templates SET updated_at = now() - interval '1 day'`;
      const [before] = await listMessages();

      const next = { ...DRAFT, title: 'שם אחר', buttonLabel: '', buttonUrl: '' };
      expect(await save({ id, revision: 1, draft: next })).toEqual({ id, revision: 2 });
      const list = await listMessages();
      expect(list).toMatchObject([{ id, title: 'שם אחר', button: null, imageUrl: null, statusNote: '', revision: 2 }]);
      expect(list[0].updatedAt > before.updatedAt).toBe(true);
    });

    it.each([
      ['reached Meta', 'pending', ''],
      ['may have reached Meta', 'draft', UNKNOWN_OUTCOME_NOTE],
    ] as const)('never writes over a message that %s', async (_name, status, note) => {
      const id = await saved();
      await setMessageStatus(id, status, note);
      expect(await save({ id, revision: 1, draft: { ...DRAFT, title: 'שם אחר' } })).toBeNull();
      expect((await listMessages())[0].title).toBe('ספר חדש');
    });

    it('answers null for a draft that is gone', async () => {
      expect(await save({ id: 999, revision: 1 })).toBeNull();
      expect(await listMessages()).toEqual([]);
    });

    describe('on two screens', () => {
      const write = (id: number, editor: string, revision: number, title: string) =>
        save({ id, editor, revision, draft: { ...DRAFT, title } });
      const title = async () => (await listMessages())[0].title;

      it('never writes over what another screen wrote after this one opened', async () => {
        const id = await saved();
        expect(await write(id, 'computer', 1, 'מהמחשב')).toEqual({ id, revision: 2 });
        expect(await write(id, 'phone', 1, 'מהטלפון')).toBeNull();
        expect(await title()).toBe('מהמחשב');
      });

      it('a screen that opened the newest text goes on with it', async () => {
        const id = await saved();
        await write(id, 'computer', 1, 'מהמחשב');
        expect(await write(id, 'phone', 2, 'מהטלפון')).toEqual({ id, revision: 3 });
        expect(await write(id, 'computer', 2, 'שוב מהמחשב')).toBeNull();
        expect(await title()).toBe('מהטלפון');
      });

      it('a first save whose answer was lost on the way makes no second draft', async () => {
        const first = await save({ editor: 'phone' });
        const again = await save({ editor: 'phone', draft: { ...DRAFT, title: 'עוד מילה' } });
        expect(again).toEqual({ id: first!.id, revision: 2 });
        expect(await listMessages()).toMatchObject([{ title: 'עוד מילה' }]);
      });

      it('and answers null when that first draft is at Meta by now, or may be', async () => {
        const { id } = (await save({ editor: 'phone' }))!;
        await setMessageStatus(id, 'draft', UNKNOWN_OUTCOME_NOTE);
        expect(await save({ editor: 'phone' })).toBeNull();
        expect(await listMessages()).toHaveLength(1);
      });

      it('a screen whose last answer was lost on the way can save again', async () => {
        const id = await saved();
        await write(id, 'computer', 1, 'נשמר, והתשובה אבדה');
        expect(await write(id, 'computer', 1, 'עוד מילה')).toEqual({ id, revision: 3 });
        expect(await title()).toBe('עוד מילה');
      });
    });

    it('remembers which message it fixes, while that one exists', async () => {
      const rejected = await saved();
      await setMessageStatus(rejected, 'rejected', 'X');
      const fix = await saved({ fixesId: rejected });
      const lost = await saved({ fixesId: 999 });
      const fixes = async () => Object.fromEntries((await listMessages()).map((m) => [m.id, m.fixesId]));
      expect(await fixes()).toEqual({ [rejected]: null, [fix]: rejected, [lost]: null });

      await save({ id: fix, revision: 1 });
      expect((await fixes())[fix]).toBe(rejected);
      await removeMessage(rejected, false);
      expect((await fixes())[fix]).toBeNull();
    });
  });

  it('gives the stored picture of a message, or null', async () => {
    const id = await saved({ imageUrl: 'https://blob.example.test/a.png' });
    expect(await storedImageOf(id)).toBe('https://blob.example.test/a.png');
    expect(await storedImageOf(await saved())).toBeNull();
    expect(await storedImageOf(999)).toBeNull();
  });

  describe('on the way to Meta', () => {
    it('one run claims a draft, under the name Meta will know', async () => {
      const id = await saved();
      expect(await claimDraft(id, 'wa_x', 1)).toBe(true);
      expect(await claimDraft(id, 'wa_y', 1)).toBe(false);
      expect(await listMessages()).toMatchObject([{ name: 'wa_x', status: 'draft', statusNote: UNKNOWN_OUTCOME_NOTE }]);
    });

    it('takes only the text that was read', async () => {
      const id = await saved();
      await save({ id, revision: 1, draft: { ...DRAFT, title: 'תוקן בינתיים' } });
      expect(await claimDraft(id, 'wa_x', 1)).toBe(false);
      expect(await listMessages()).toMatchObject([{ statusNote: '' }]);
    });

    it('writes the ending of its own run only', async () => {
      const id = await saved();
      await claimDraft(id, 'wa_x', 1);
      await settleDraft(id, 'wa_other', 'draft', 'לא שלו');
      expect((await listMessages())[0].statusNote).toBe(UNKNOWN_OUTCOME_NOTE);
      await settleDraft(id, 'wa_x', 'pending', '');
      expect(await listMessages()).toMatchObject([{ status: 'pending', statusNote: '' }]);
      await settleDraft(id, 'wa_x', 'draft', 'מאוחר מדי');
      expect((await listMessages())[0].status).toBe('pending');
    });

    it('a note about a run that never reached Meta stays off a claimed message', async () => {
      const id = await saved();
      await noteOnDraft(id, 'לא נשלחה');
      expect((await listMessages())[0].statusNote).toBe('לא נשלחה');
      await claimDraft(id, 'wa_x', 1);
      await noteOnDraft(id, 'לא נשלחה');
      expect((await listMessages())[0].statusNote).toBe(UNKNOWN_OUTCOME_NOTE);
    });
  });

  describe('removing', () => {
    it.each(['draft', 'pending', 'approved', 'rejected', 'unavailable'] as const)('removes a message that never went out: %s', async (status) => {
      const id = await saved();
      await setMessageStatus(id, status, '');
      expect(await removeMessage(id, false)).toBe(true);
      expect(await listMessages()).toEqual([]);
    });

    it('keeps one that Meta may have, until that is known', async () => {
      const id = await saved();
      await claimDraft(id, 'wa_x', 1);
      expect(await removeMessage(id, false)).toBe(false);
      await settleDraft(id, 'wa_x', 'draft', 'Meta סירבה');
      expect(await removeMessage(id, false)).toBe(true);
    });

    it('takes its finished practice sends with it', async () => {
      const id = await saved();
      await addCampaign(id, true);
      await sql`INSERT INTO campaign_recipients (campaign_id, phone, status) SELECT id, '+972501111111', 'dry_run' FROM campaigns`;
      expect(await removeMessage(id, true)).toBe(true);
      expect(await sql`SELECT id FROM campaigns`).toEqual([]);
      expect(await sql`SELECT phone FROM campaign_recipients`).toEqual([]);
    });

    it.each([
      ['went out', false, 'done'],
      ['is going out', false, 'sending'],
      ['is being practised', true, 'paused'],
    ] as const)('keeps a message that %s', async (_name, dryRun, status) => {
      const id = await saved();
      await addCampaign(id, dryRun, status);
      expect(await removeMessage(id, dryRun)).toBe(false);
      expect(await listMessages()).toHaveLength(1);
      expect(await sql`SELECT status FROM campaigns`).toEqual([{ status }]);
    });

    it('a practice send left open does not hold the message once the site sends for real', async () => {
      const id = await saved();
      await addCampaign(id, true, 'sending');
      expect(await removeMessage(id, false)).toBe(true);
      expect(await sql`SELECT id FROM campaigns`).toEqual([]);
    });

    it('answers false for a message that is gone', async () => {
      expect(await removeMessage(999, false)).toBe(false);
    });
  });
});
