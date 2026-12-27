import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  admin: true,
  email: null as Record<string, unknown> | null,
  ready: true,
  readyAsks: [] as unknown[],
  dryRun: false,
  started: true,
  refusal: { kind: 'unclear' } as Record<string, unknown>,
  throwIn: null as string | null,
  startCalls: [] as unknown[],
}));

vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/email-campaigns/drafts', () => ({
  loadEmail: async () => {
    if (state.throwIn === 'load') throw new Error('db down');
    return state.email;
  },
}));
vi.mock('@/lib/email-campaigns/campaigns', () => ({
  startCampaign: async (input: unknown) => {
    state.startCalls.push(input);
    if (state.throwIn === 'start') throw new Error('db down');
    return state.started;
  },
  whyNotStarted: async () => state.refusal,
}));
vi.mock('@/lib/email-campaigns/config', () => ({
  loadEmailCampaignConfig: () => ({ dryRun: state.dryRun, batchSize: 100 }),
}));
vi.mock('@/lib/email-campaigns/shop', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/email-campaigns/shop')>()),
  isSenderReady: (options: { real: boolean }) => {
    state.readyAsks.push(options);
    return state.ready;
  },
}));

import { SENDER_NOT_READY } from '@/lib/email-campaigns/shop';
const changed = vi.hoisted(() => ({ jobs: [] as string[] }));
vi.mock('@/lib/cron-work', () => ({ workChanged: (job: string) => changed.jobs.push(job) }));

import { POST } from './route';

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) =>
  new Request('http://localhost/api/admin/emails/1/send', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const content = {
  name: 'n', subject: 's', preheader: '', headline: 'h', body: 'b',
  buttonLabel: 'לחנות', buttonUrl: 'https://kidcode.org.il/shop', imageUrl: null,
};
const valid = { audience: 'all', confirmedCount: 40, revision: 3, dryRun: false };

beforeEach(() => {
  changed.jobs = [];
  Object.assign(state, {
    admin: true,
    email: { id: 1, status: 'draft', revision: 3, content },
    ready: true,
    readyAsks: [],
    dryRun: false,
    started: true,
    refusal: { kind: 'unclear' },
    throwIn: null,
    startCalls: [],
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/emails/[id]/send', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await POST(post(valid), ctx('1'))).status).toBe(401);
    expect(state.startCalls).toHaveLength(0);
  });

  it('refuses a bad id and bad bodies with 400', async () => {
    expect((await POST(post(valid), ctx('0'))).status).toBe(400);
    expect((await POST(post('nope'), ctx('1'))).status).toBe(400);
    const bad = [
      { ...valid, audience: 'everyone' },
      { ...valid, confirmedCount: -1 },
      { ...valid, confirmedCount: 1.5 },
      { ...valid, confirmedCount: '40' },
      { ...valid, revision: 0 },
      { ...valid, revision: 'x' },
      { ...valid, dryRun: 'false' },
      { audience: 'all', confirmedCount: 1, revision: 1 },
    ];
    for (const body of bad) expect((await POST(post(body), ctx('1'))).status).toBe(400);
    expect(state.startCalls).toHaveLength(0);
  });

  it('refuses when the mode differs from the server', async () => {
    state.dryRun = true;
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('מצב השליחה השתנה. כדאי לרענן את העמוד.');
    expect(state.startCalls).toHaveLength(0);
  });

  it('refuses a real send while a real send is not ready (address, unsubscribe or webhook secret)', async () => {
    state.ready = false;
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(SENDER_NOT_READY);
    expect(state.startCalls).toHaveLength(0);
    expect(state.readyAsks).toEqual([{ real: true }]);
  });

  it('passes a dry run on to startCampaign without asking whether a real send could go', async () => {
    state.ready = false;
    state.dryRun = true;
    const res = await POST(post({ ...valid, dryRun: true }), ctx('1'));
    expect(res.status).toBe(201);
    expect(state.readyAsks).toEqual([]);
  });

  it('answers 404 when the email is missing', async () => {
    state.email = null;
    expect((await POST(post(valid), ctx('1'))).status).toBe(404);
  });

  it('refuses content with problems and answers them', async () => {
    state.email = { id: 1, status: 'draft', revision: 3, content: { ...content, buttonUrl: 'http://x.co' } };
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(409);
    expect((await res.json()).problems.length).toBeGreaterThan(0);
    expect(state.startCalls).toHaveLength(0);
  });

  it('starts the campaign and answers 201', async () => {
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(201);
    expect(changed.jobs).toEqual(['email-campaigns']);
    expect(await res.json()).toEqual({ ok: true });
    expect(state.startCalls).toEqual([{ id: 1, ...valid }]);
  });

  it('answers the new count when it changed', async () => {
    state.started = false;
    state.refusal = { kind: 'count', count: 41 };
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ count: 41 });
  });

  it.each([
    ['not-draft', 'המייל כבר נשלח או נמחק.'],
    ['not-tested', 'צריך לשלוח בדיקה של הנוסח הנוכחי לפני השליחה.'],
    ['other-open', 'מייל אחר נשלח עכשיו. אפשר לשלוח כשהוא יסתיים.'],
    ['unclear', 'השליחה לא התחילה. כדאי לרענן את העמוד ולנסות שוב.'],
  ])('answers 409 for a refusal of kind %s', async (kind, text) => {
    state.started = false;
    state.refusal = { kind };
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(text);
  });

  it('answers 500 on a store error', async () => {
    state.throwIn = 'start';
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('שגיאה, כדאי לנסות שוב.');
  });
});
