import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import { claimDraft, noteOnDraft, removeMessage, saveDraft, settleDraft, storedImageOf } from './drafts';
import { UNKNOWN_OUTCOME_NOTE } from './message-notes';
import { listMessages, setMessageStatus } from './messages';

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
  const save = (extra: Partial<Parameters<typeof saveDraft>[0]> = {}) =>
    saveDraft({ id: null, draft: DRAFT, imageUrl: null, fixesId: null, ...extra });
  const saved = async (extra: Parameters<typeof save>[0] = {}) => (await save(extra))!;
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

      expect(await save({ id, draft: { ...DRAFT, title: 'שם אחר', buttonLabel: '', buttonUrl: '' } })).toBe(id);
      const list = await listMessages();
      expect(list).toMatchObject([{ id, title: 'שם אחר', button: null, imageUrl: null, statusNote: '' }]);
      expect(list[0].updatedAt > before.updatedAt).toBe(true);
    });

    it.each([
      ['reached Meta', 'pending', ''],
      ['may have reached Meta', 'draft', UNKNOWN_OUTCOME_NOTE],
    ] as const)('never writes over a message that %s', async (_name, status, note) => {
      const id = await saved();
      await setMessageStatus(id, status, note);
      expect(await save({ id, draft: { ...DRAFT, title: 'שם אחר' } })).toBeNull();
      expect((await listMessages())[0].title).toBe('ספר חדש');
    });

    it('answers null for a draft that is gone', async () => {
      expect(await save({ id: 999 })).toBeNull();
      expect(await listMessages()).toEqual([]);
    });

    it('remembers which message it fixes, while that one exists', async () => {
      const rejected = await saved();
      await setMessageStatus(rejected, 'rejected', 'X');
      const fix = await saved({ fixesId: rejected });
      const lost = await saved({ fixesId: 999 });
      const fixes = async () => Object.fromEntries((await listMessages()).map((m) => [m.id, m.fixesId]));
      expect(await fixes()).toEqual({ [rejected]: null, [fix]: rejected, [lost]: null });

      await save({ id: fix });
      expect((await fixes())[fix]).toBe(rejected);
      await removeMessage(rejected);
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
      expect(await claimDraft(id, 'wa_x')).toBe(true);
      expect(await claimDraft(id, 'wa_y')).toBe(false);
      expect(await listMessages()).toMatchObject([{ name: 'wa_x', status: 'draft', statusNote: UNKNOWN_OUTCOME_NOTE }]);
    });

    it('writes the ending of its own run only', async () => {
      const id = await saved();
      await claimDraft(id, 'wa_x');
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
      await claimDraft(id, 'wa_x');
      await noteOnDraft(id, 'לא נשלחה');
      expect((await listMessages())[0].statusNote).toBe(UNKNOWN_OUTCOME_NOTE);
    });
  });

  describe('removing', () => {
    it.each(['draft', 'pending', 'approved', 'rejected', 'unavailable'] as const)('removes a message that never went out: %s', async (status) => {
      const id = await saved();
      await setMessageStatus(id, status, '');
      expect(await removeMessage(id)).toBe(true);
      expect(await listMessages()).toEqual([]);
    });

    it('takes its finished practice sends with it', async () => {
      const id = await saved();
      await addCampaign(id, true);
      await sql`INSERT INTO campaign_recipients (campaign_id, phone, status) SELECT id, '+972501111111', 'dry_run' FROM campaigns`;
      expect(await removeMessage(id)).toBe(true);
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
      expect(await removeMessage(id)).toBe(false);
      expect(await listMessages()).toHaveLength(1);
      expect(await sql`SELECT status FROM campaigns`).toEqual([{ status }]);
    });

    it('answers false for a message that is gone', async () => {
      expect(await removeMessage(999)).toBe(false);
    });
  });
});
