import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import { copyEmail, deleteDraft, listEmails, loadEmail, markTested, saveEmailDraft } from './drafts';
import { DEFAULT_CONTENT as content, addDraft, sql, useEmailDb } from './campaigns.test-helpers';

async function firstSave(editor = 'e1') {
  return (await saveEmailDraft({ id: null, revision: null, editor, content }))!;
}

async function setDone(id: number) {
  await sql`UPDATE email_campaigns SET status = 'done', finished_at = now() WHERE id = ${id}`;
}

describe('email drafts', () => {
  useEmailDb();

  it('a first save that arrives twice is still one draft', async () => {
    const a = await saveEmailDraft({ id: null, revision: null, editor: 'e1', content });
    const b = await saveEmailDraft({ id: null, revision: null, editor: 'e1', content });
    expect(b!.id).toBe(a!.id);
    expect(b!.revision).toBe(2);
  });

  it('trims the text on save', async () => {
    const { id } = await firstSave();
    await saveEmailDraft({ id, revision: 1, editor: 'e1', content: { ...content, subject: '  שלום  ', imageUrl: ' ' } });
    const loaded = (await loadEmail(id))!;
    expect(loaded.content.subject).toBe('שלום');
    expect(loaded.content.imageUrl).toBeNull();
  });

  it('a screen that saw an older text does not write over a newer one', async () => {
    const { id } = await firstSave();
    await saveEmailDraft({ id, revision: 1, editor: 'e1', content }); // revision 2
    expect(await saveEmailDraft({ id, revision: 1, editor: 'e2', content })).toBeNull();
  });

  it('a sent email can be neither saved, deleted nor marked tested', async () => {
    const { id } = await firstSave();
    await setDone(id);
    expect(await saveEmailDraft({ id, revision: 1, editor: 'e1', content })).toBeNull();
    expect(await deleteDraft(id)).toBe(false);
    expect(await markTested(id, 1)).toBe(false);
    expect(await saveEmailDraft({ id: null, revision: null, editor: 'e1', content })).toBeNull();
  });

  it('deletes a draft', async () => {
    const id = await addDraft();
    expect(await deleteDraft(id)).toBe(true);
    expect(await loadEmail(id)).toBeNull();
  });

  it('marking tested needs the current revision', async () => {
    const { id } = await firstSave();
    await saveEmailDraft({ id, revision: 1, editor: 'e1', content }); // revision 2
    expect(await markTested(id, 1)).toBe(false);
    expect(await markTested(id, 2)).toBe(true);
    expect((await loadEmail(id))!.testedRevision).toBe(2);
  });

  it('a copy is a new untested draft with the same content', async () => {
    const id = await addDraft({ imageUrl: 'https://blob.example.test/a.png' });
    await sql`UPDATE email_campaigns SET status = 'done', audience = 'all', note = 'x', tested_revision = 1 WHERE id = ${id}`;
    const copyId = (await copyEmail(id, 'e3'))!;
    expect(copyId).not.toBe(id);
    const copy = (await loadEmail(copyId))!;
    expect(copy.status).toBe('draft');
    expect(copy.testedRevision).toBeNull();
    expect(copy.audience).toBeNull();
    expect(copy.note).toBe('');
    expect(copy.revision).toBe(1);
    expect(copy.content).toEqual({ ...content, imageUrl: 'https://blob.example.test/a.png' });
    expect(await copyEmail(id, 'e3')).toBe(copyId);
    expect(await copyEmail(999999, 'e3')).toBeNull();
  });

  it('lists open campaigns first, then drafts by last change, then sent ones by finish', async () => {
    // The later date always has the lower id, so the id tiebreak cannot pass this by itself.
    const doneNew = await addDraft();
    const doneOld = await addDraft();
    const draftNew = await addDraft();
    const draftOld = await addDraft();
    const open = await addDraft();
    await sql`UPDATE email_campaigns SET status = 'done', finished_at = '2026-02-01' WHERE id = ${doneNew}`;
    await sql`UPDATE email_campaigns SET status = 'done', finished_at = '2026-01-01' WHERE id = ${doneOld}`;
    await sql`UPDATE email_campaigns SET updated_at = '2026-04-01' WHERE id = ${draftNew}`;
    await sql`UPDATE email_campaigns SET updated_at = '2026-03-01' WHERE id = ${draftOld}`;
    await sql`UPDATE email_campaigns SET status = 'paused', started_at = now() WHERE id = ${open}`;
    const ids = (await listEmails()).map((r) => r.id);
    expect(ids).toEqual([open, draftNew, draftOld, doneNew, doneOld]);
  });

  it('lists a sending campaign ahead of drafts too', async () => {
    const draft = await addDraft();
    const open = await addDraft();
    await sql`UPDATE email_campaigns SET status = 'sending', started_at = now() WHERE id = ${open}`;
    expect((await listEmails()).map((r) => r.id)).toEqual([open, draft]);
  });

  it('a save with an old revision by the same editor still succeeds', async () => {
    const { id } = await firstSave('e1');
    await saveEmailDraft({ id, revision: 1, editor: 'e1', content }); // revision 2
    const retry = await saveEmailDraft({ id, revision: 1, editor: 'e1', content });
    expect(retry).toEqual({ id, revision: 3 });
  });

  it("counts each listed email's people, handled, sent, bounced and clicks", async () => {
    const a = await addDraft();
    const b = await addDraft();
    await sql`
      INSERT INTO email_campaign_recipients (campaign_id, email, status, clicked_at) VALUES
        (${a}, 'q@x.test', 'queued', NULL),
        (${a}, 's@x.test', 'sending', NULL),
        (${a}, 'a@x.test', 'sent', now()),
        (${a}, 'd@x.test', 'dry_run', NULL),
        (${a}, 'f@x.test', 'failed', NULL),
        (${b}, 'z@x.test', 'sent', NULL)`;
    await sql`UPDATE email_campaign_recipients SET bounced_at = now() WHERE campaign_id = ${b}`;
    const rows = await listEmails();
    const ra = rows.find((r) => r.id === a)!;
    expect(ra).toMatchObject({ total: 5, handled: 3, sent: 2, bounced: 0, clicked: 1 });
    expect(rows.find((r) => r.id === b)).toMatchObject({ total: 1, handled: 1, sent: 1, bounced: 1, clicked: 0 });
  });

  it('lists an email with no people as zeros', async () => {
    await addDraft();
    expect((await listEmails())[0]).toMatchObject({ total: 0, handled: 0, sent: 0, bounced: 0, clicked: 0, imageUrl: null });
  });
});
