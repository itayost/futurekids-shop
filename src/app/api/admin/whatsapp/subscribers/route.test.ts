import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({
  admin: true,
  db: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
}));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v),
}));

import { GET } from './route';

describe('GET /api/admin/whatsapp/subscribers', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    state.db = await createTestDb();
  });
  beforeEach(async () => {
    state.admin = true;
    await state.db!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v);

  it('is 401 without admin', async () => {
    state.admin = false;
    expect((await GET()).status).toBe(401);
  });

  it('lists newest consent first and marks an opted-out member', async () => {
    await sql`INSERT INTO wa_subscribers (phone, first_name, email, consent_text, consented_at)
              VALUES ('+972501111111', 'דנה', 'dana@example.test', 't', now() - interval '2 days'),
                     ('+972502222222', 'רן', 'ran@example.test', 't', now() - interval '1 day')`;
    await sql`INSERT INTO wa_opt_outs (phone, reason) VALUES ('+972501111111', 'reply')`;

    const body = await (await GET()).json();

    expect(body.subscribers.map((s: { phone: string }) => s.phone)).toEqual(['+972502222222', '+972501111111']);
    expect(body.subscribers[0]).toMatchObject({ firstName: 'רן', email: 'ran@example.test', optedOut: false });
    expect(body.subscribers[1].optedOut).toBe(true);
  });

  it('is 500 with a Hebrew message when the database fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await state.db!.sql`DROP TABLE wa_subscribers CASCADE`;
    const res = await GET();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'שגיאה בטעינת רשימת התפוצה' });
    state.db = await (await import('@/test/pg')).createTestDb();
  });
});
