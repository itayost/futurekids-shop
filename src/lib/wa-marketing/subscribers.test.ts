import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POPUP_CONSENT_TEXT } from '@/lib/whatsapp/consent-text';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v),
}));

import { saveSubscriber } from './subscribers';

const DANA = { phone: '+972501234567', firstName: 'דנה', email: 'dana@example.test' };

describe('saveSubscriber', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v);

  it('stores the number with the exact consent text and clears an earlier opt-out', async () => {
    await sql`INSERT INTO wa_opt_outs (phone, reason) VALUES (${DANA.phone}, ${'reply'})`;
    await saveSubscriber(DANA);
    expect(await sql`SELECT consent_text, source FROM wa_subscribers`).toEqual([
      { consent_text: POPUP_CONSENT_TEXT, source: 'popup' },
    ]);
    expect(await sql`SELECT * FROM wa_opt_outs`).toEqual([]);
  });

  it('leaves the opt-out of another number alone', async () => {
    await sql`INSERT INTO wa_opt_outs (phone, reason) VALUES (${'+972509999999'}, ${'reply'})`;
    await saveSubscriber(DANA);
    expect(await sql`SELECT phone FROM wa_opt_outs`).toEqual([{ phone: '+972509999999' }]);
  });

  it('joining again keeps one row, renews the consent time and keeps the old name when none is given', async () => {
    await saveSubscriber(DANA);
    await sql`UPDATE wa_subscribers SET consented_at = now() - interval '30 days'`;
    await saveSubscriber({ ...DANA, firstName: '' });
    const rows = await sql`SELECT first_name, consented_at > now() - interval '1 minute' AS fresh FROM wa_subscribers`;
    expect(rows).toEqual([{ first_name: 'דנה', fresh: true }]);
  });

  it('takes a new name and email when joining again with them', async () => {
    await saveSubscriber(DANA);
    await saveSubscriber({ ...DANA, firstName: 'דנית', email: 'new@example.test' });
    expect(await sql`SELECT first_name, email FROM wa_subscribers`).toEqual([
      { first_name: 'דנית', email: 'new@example.test' },
    ]);
  });
});
