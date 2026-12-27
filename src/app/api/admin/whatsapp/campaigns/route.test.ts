import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({
  admin: true,
  db: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
  quiet: false,
  createCalls: 0,
  forceNull: false,
}));
vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v),
}));
vi.mock('@/lib/wa-marketing/campaigns', async (original) => {
  const real = await original<typeof import('@/lib/wa-marketing/campaigns')>();
  return {
    ...real,
    createCampaign: async (input: Parameters<typeof real.createCampaign>[0]) => {
      state.createCalls += 1;
      return state.forceNull ? null : real.createCampaign(input);
    },
  };
});
vi.mock('@/lib/quiet-hours', () => ({ isWhatsAppQuietHours: () => state.quiet }));

const changed = vi.hoisted(() => ({ jobs: [] as string[] }));
vi.mock('@/lib/cron-work', () => ({ workChanged: (job: string) => changed.jobs.push(job) }));

import { GET, POST } from './route';

const ENV = {
  WHATSAPP_PHONE_NUMBER_ID: '555',
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify',
  WHATSAPP_ACCESS_TOKEN: 'static-token-secret',
  WHATSAPP_WABA_ID: 'waba-1',
  CAMPAIGN_DAILY_CAP: '150',
};

function setEnv(env: Record<string, string>) {
  for (const key of Object.keys(process.env).filter((k) => k.startsWith('WHATSAPP_') || k.startsWith('CAMPAIGN_'))) {
    vi.stubEnv(key, '');
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

/** The mode the page showed defaults to the server's default, dry run. */
function post(body: unknown) {
  const withMode = typeof body === 'object' && body !== null && !Array.isArray(body) ? { dryRun: true, ...body } : body;
  return new Request('http://localhost/api/admin/whatsapp/campaigns', {
    method: 'POST',
    body: typeof withMode === 'string' ? withMode : JSON.stringify(withMode),
    headers: { 'content-type': 'application/json' },
  });
}

/** Meta lists one template with the given status. */
function fakeMeta(status = 'APPROVED') {
  const fetchMock = vi.fn(async (url: string) =>
    String(url).includes('/message_templates')
      ? Response.json({ data: [{ name: 'wa_1', language: 'he', status }] })
      : Response.json({}),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

// Fragments are composed into bigger statements and never awaited, so only awaiting fails.
const failingSql = () => ({ then: (_ok: unknown, fail: (e: Error) => void) => fail(new Error('db down')) });

describe('admin WhatsApp campaigns route', () => {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    state.db = await createTestDb();
  });
  beforeEach(async () => {
    changed.jobs = [];
    state.admin = true;
    state.quiet = false;
    state.createCalls = 0;
    state.forceNull = false;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setEnv(ENV);
    await state.db!.clear();
  });
  const sql = (s: TemplateStringsArray, ...v: unknown[]) => state.db!.sql(s, ...v);

  async function seedMessage(status = 'approved') {
    const rows = await sql`
      INSERT INTO wa_templates (name, title, body, uses_name, status)
      VALUES ('wa_1', 'ספר חדש', 'b', false, ${status}) RETURNING id`;
    return Number(rows[0].id);
  }
  async function seedSubscribers(n: number) {
    for (let i = 0; i < n; i++) {
      await sql`INSERT INTO wa_subscribers (phone, first_name, email, consent_text)
        VALUES (${`+97250000000${i}`}, 'דנה', ${`a${i}@example.test`}, 'c')`;
    }
  }

  describe('GET', () => {
    it('is 401 without admin', async () => {
      state.admin = false;
      expect((await GET()).status).toBe(401);
    });

    it('is 503 without configuration', async () => {
      setEnv({});
      const res = await GET();
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'הוואטסאפ עוד לא מוגדר באתר.' });
    });

    it('gives the campaigns with the server mode, the cap and quiet hours', async () => {
      const id = await seedMessage();
      await sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (${id}, 'sending', true)`;
      state.quiet = true;
      const body = await (await GET()).json();
      expect(body).toMatchObject({
        dryRun: true,
        dailyCap: 150,
        quiet: true,
        capLeft: 150,
        campaigns: [{ title: 'ספר חדש', status: 'sending', dryRun: true, settling: false }],
      });
    });

    it('says how many people are on the list now, and how fast a send goes', async () => {
      await seedSubscribers(3);
      await sql`INSERT INTO wa_opt_outs (phone, reason) VALUES ('+972500000001', 'reply')`;
      vi.stubEnv('CAMPAIGN_SEND_RATE_PER_MINUTE', '20');
      expect(await (await GET()).json()).toMatchObject({ listSize: 2, sendsPerMinute: 20 });
    });

    it('says what is left of the daily cap, counted in the server mode only and never below zero', async () => {
      const id = await seedMessage();
      const addSends = async (dryRun: boolean, count: number) => {
        const [campaign] = await sql`
          INSERT INTO campaigns (template_id, status, dry_run) VALUES (${id}, 'sending', ${dryRun}) RETURNING id`;
        for (let i = 0; i < count; i++) {
          await sql`INSERT INTO campaign_recipients (campaign_id, phone, status, claimed_at)
            VALUES (${campaign.id}, ${`+97250000000${i}`}, ${dryRun ? 'dry_run' : 'sent'}, now())`;
        }
      };
      const capLeft = async () => (await (await GET()).json()).capLeft;
      await addSends(true, 3);
      await addSends(false, 2);

      setEnv({ ...ENV, CAMPAIGN_DAILY_CAP: '3' });
      expect(await capLeft()).toBe(0);
      setEnv({ ...ENV, CAMPAIGN_DAILY_CAP: '2' });
      expect(await capLeft()).toBe(0);
      setEnv({ ...ENV, CAMPAIGN_DAILY_CAP: '4' });
      expect(await capLeft()).toBe(1);
      setEnv({ ...ENV, CAMPAIGN_DAILY_CAP: '3', WHATSAPP_DRY_RUN: 'false' });
      expect(await capLeft()).toBe(1);
    });

    it('reports a real mode only for the exact value false', async () => {
      setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'false' });
      expect((await (await GET()).json()).dryRun).toBe(false);
    });

    it('answers 500 with a Hebrew error when the database fails', async () => {
      const real = state.db!;
      state.db = { ...real, sql: failingSql } as unknown as typeof real;
      try {
        const res = await GET();
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: 'שגיאה בטעינת השליחות' });
      } finally {
        state.db = real;
      }
      expect(console.error).toHaveBeenCalledWith('Admin WhatsApp campaigns list error:', 'db down');
    });
  });

  describe('POST', () => {
    it('is 401 without admin, and asks nobody', async () => {
      state.admin = false;
      const fetchMock = fakeMeta();
      expect((await POST(post({ messageId: 1, confirmedCount: 1 }))).status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('checks the admin before the body and the configuration', async () => {
      state.admin = false;
      setEnv({});
      expect((await POST(post('not json'))).status).toBe(401);
    });

    it('is 400 for values that are not positive safe integers', async () => {
      fakeMeta();
      const bad = [
        {},
        { messageId: 1 },
        { messageId: 0, confirmedCount: 1 },
        { messageId: 1, confirmedCount: 0 },
        { messageId: 1, confirmedCount: -3 },
        { messageId: 1, confirmedCount: 1.5 },
        { messageId: '1', confirmedCount: 1 },
        { messageId: 1, confirmedCount: 1e21 },
        { messageId: 1, confirmedCount: null },
        { messageId: 1, confirmedCount: 2_147_483_648 },
        { messageId: 2_147_483_648, confirmedCount: 1 },
        { messageId: 1, confirmedCount: 1, dryRun: 'true' },
        { messageId: 1, confirmedCount: 1, dryRun: null },
        { messageId: 1, confirmedCount: 1, dryRun: undefined },
        'not json',
        'null',
      ];
      for (const body of bad) {
        const res = await POST(post(body));
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: 'הבקשה לא תקינה. רעננו את הדף ונסו שוב.' });
      }
    });

    it('is 503 without configuration', async () => {
      setEnv({});
      const res = await POST(post({ messageId: 1, confirmedCount: 1 }));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'הוואטסאפ עוד לא מוגדר באתר.' });
    });

    it('creates a campaign for the confirmed count and answers 201 with its id', async () => {
      const id = await seedMessage();
      await seedSubscribers(3);
      fakeMeta();
      const res = await POST(post({ messageId: id, confirmedCount: 3 }));
      expect(res.status).toBe(201);
      expect(changed.jobs).toEqual(['whatsapp-campaigns']);
      const { id: campaignId } = await res.json();
      const rows = await sql`SELECT status FROM campaigns WHERE id = ${campaignId}`;
      expect(rows[0].status).toBe('sending');
      const people = await sql`SELECT count(*) AS n FROM campaign_recipients WHERE campaign_id = ${campaignId}`;
      expect(Number(people[0].n)).toBe(3);
    });

    it('creates the campaign in the server mode when the page showed that mode', async () => {
      const id = await seedMessage();
      await seedSubscribers(1);
      fakeMeta();
      expect((await POST(post({ messageId: id, confirmedCount: 1, dryRun: true }))).status).toBe(201);
      expect((await sql`SELECT dry_run FROM campaigns`)[0].dry_run).toBe(true);

      await state.db!.clear();
      const id2 = await seedMessage();
      await seedSubscribers(1);
      setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'false' });
      expect((await POST(post({ messageId: id2, confirmedCount: 1, dryRun: false }))).status).toBe(201);
      expect((await sql`SELECT dry_run FROM campaigns`)[0].dry_run).toBe(false);
    });

    it('is 409 before Meta is asked and before anything is created when the page showed the other mode, both ways', async () => {
      const id = await seedMessage();
      await seedSubscribers(1);
      const fetchMock = fakeMeta();
      const text = 'האתר עבר בינתיים בין תרגול לשליחה אמיתית. צריך לרענן את הדף ולבדוק שוב.';

      // The server is in dry run, the page showed a real send.
      const toTrial = await POST(post({ messageId: id, confirmedCount: 1, dryRun: false }));
      expect(toTrial.status).toBe(409);
      expect(await toTrial.json()).toEqual({ error: text });

      // The server sends for real, the page showed a trial.
      setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'false' });
      const toReal = await POST(post({ messageId: id, confirmedCount: 1, dryRun: true }));
      expect(toReal.status).toBe(409);
      expect(await toReal.json()).toEqual({ error: text });

      expect(state.createCalls).toBe(0);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await sql`SELECT id FROM campaigns`).toEqual([]);
    });

    it('refreshes the statuses from Meta first, so a message Meta withdrew is refused', async () => {
      const id = await seedMessage();
      await seedSubscribers(2);
      setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'false' });
      fakeMeta('REJECTED');
      const res = await POST(post({ messageId: id, confirmedCount: 2, dryRun: false }));
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'ההודעה לא מאושרת כרגע ב-Meta, אז אי אפשר לשלוח אותה.' });
      expect(await sql`SELECT id FROM campaigns`).toEqual([]);
    });

    it('is 502 and creates nothing when Meta cannot be asked, outside dry run', async () => {
      const id = await seedMessage();
      await seedSubscribers(1);
      setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'false' });
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
      const res = await POST(post({ messageId: id, confirmedCount: 1, dryRun: false }));
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({
        error: 'לא הצלחנו לבדוק מול Meta שההודעה עדיין מאושרת. אפשר לנסות שוב בעוד כמה דקות.',
      });
      expect(await sql`SELECT id FROM campaigns`).toEqual([]);
    });

    it('in dry run logs a failed refresh and uses the stored statuses', async () => {
      const id = await seedMessage();
      await seedSubscribers(1);
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
      const res = await POST(post({ messageId: id, confirmedCount: 1 }));
      expect(res.status).toBe(201);
      expect(console.error).toHaveBeenCalled();
    });

    it('is 409 with the new count when the list changed', async () => {
      const id = await seedMessage();
      await seedSubscribers(3);
      fakeMeta();
      const res = await POST(post({ messageId: id, confirmedCount: 2 }));
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ count: 3 });
      expect(await sql`SELECT id FROM campaigns`).toEqual([]);
    });

    it('is 409 with the count zero when nobody is left', async () => {
      const id = await seedMessage();
      fakeMeta();
      const res = await POST(post({ messageId: id, confirmedCount: 1 }));
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ count: 0 });
    });

    it('is 409 for a message that is missing or not approved, before the count is checked', async () => {
      const id = await seedMessage('pending');
      await seedSubscribers(2);
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
      const notApproved = await POST(post({ messageId: id, confirmedCount: 99 }));
      expect(notApproved.status).toBe(409);
      expect(await notApproved.json()).toEqual({ error: 'ההודעה לא מאושרת כרגע ב-Meta, אז אי אפשר לשלוח אותה.' });
      const missing = await POST(post({ messageId: id + 100, confirmedCount: 2 }));
      expect(missing.status).toBe(409);
      expect(await missing.json()).toEqual({ error: 'ההודעה לא מאושרת כרגע ב-Meta, אז אי אפשר לשלוח אותה.' });
    });

    it('says a campaign is open, not that the count is 0, on a second start in real mode', async () => {
      const id = await seedMessage();
      await seedSubscribers(2);
      setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'false' });
      fakeMeta();
      expect((await POST(post({ messageId: id, confirmedCount: 2, dryRun: false }))).status).toBe(201);
      const again = await POST(post({ messageId: id, confirmedCount: 2, dryRun: false }));
      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ error: 'ההודעה הזאת כבר נשלחת.' });
    });

    it('says a campaign is open also when it is paused, and a trial one does not block a real one', async () => {
      const id = await seedMessage();
      await seedSubscribers(2);
      fakeMeta();
      await sql`INSERT INTO campaigns (template_id, status, dry_run) VALUES (${id}, 'paused', true)`;
      const again = await POST(post({ messageId: id, confirmedCount: 2 }));
      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ error: 'ההודעה הזאת כבר נשלחת.' });

      setEnv({ ...ENV, WHATSAPP_DRY_RUN: 'false' });
      const real = await POST(post({ messageId: id, confirmedCount: 2, dryRun: false }));
      expect(real.status).toBe(201);
    });

    it('is 409 with a plain retry text when nothing explains the refusal', async () => {
      const id = await seedMessage();
      await seedSubscribers(2);
      fakeMeta();
      state.forceNull = true;
      const res = await POST(post({ messageId: id, confirmedCount: 2 }));
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'השליחה לא התחילה. אפשר לנסות שוב.' });
    });

    it('answers 500 with a Hebrew error when the database fails', async () => {
      fakeMeta();
      const real = state.db!;
      state.db = { ...real, sql: failingSql } as unknown as typeof real;
      try {
        const res = await POST(post({ messageId: 1, confirmedCount: 1 }));
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({
          error: 'לא ברור אם השליחה התחילה. כדאי לבדוק ברשימת ההודעות לפני ששולחים שוב.',
        });
      } finally {
        state.db = real;
      }
    });
  });
});
