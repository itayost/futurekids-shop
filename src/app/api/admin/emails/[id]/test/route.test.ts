import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  admin: true,
  email: null as Record<string, unknown> | null,
  ready: true,
  readyReal: true,
  readyAsks: [] as unknown[],
  allowed: true,
  firstName: 'דנה',
  result: { kind: 'sent', ids: ['r1'] } as Record<string, unknown>,
  tested: true,
  throwIn: null as string | null,
  rateCalls: [] as unknown[],
  sendCalls: [] as { emails: Record<string, unknown>[]; options: Record<string, unknown> }[],
  testedCalls: [] as unknown[],
}));

vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/email-campaigns/drafts', () => ({
  loadEmail: async () => {
    if (state.throwIn === 'load') throw new Error('db down for dana@example.com');
    return state.email;
  },
  markTested: async (...args: unknown[]) => {
    state.testedCalls.push(args);
    return state.tested;
  },
}));
vi.mock('@/lib/email-campaigns/campaigns', () => ({
  memberFirstName: async () => state.firstName,
}));
vi.mock('@/lib/email-campaigns/shop', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/email-campaigns/shop')>()),
  isSenderReady: (options: { real: boolean }) => {
    state.readyAsks.push(options);
    return options.real ? state.readyReal : state.ready;
  },
}));
vi.mock('@/lib/email-campaigns/resend-batch', () => ({
  sendBatch: async (emails: Record<string, unknown>[], options: Record<string, unknown>) => {
    state.sendCalls.push({ emails, options });
    return state.result;
  },
}));
vi.mock('@/lib/rate-limit', () => ({
  rateLimitAllows: async (params: unknown) => {
    state.rateCalls.push(params);
    return state.allowed;
  },
}));

import { SENDER_NOT_READY } from '@/lib/email-campaigns/shop';
import { POST } from './route';

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) =>
  new Request('http://localhost/api/admin/emails/1/test', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const content = {
  name: 'n', subject: 'ספרים חדשים', preheader: '', headline: 'כותרת', body: 'שלום',
  buttonLabel: 'לחנות', buttonUrl: 'https://kidcode.org.il/shop', imageUrl: null,
};
const draft = (over: Record<string, unknown> = {}) => ({
  id: 1, status: 'draft', revision: 3, content, ...over,
});
const valid = { to: 'shop@example.com', revision: 3 };

beforeEach(() => {
  Object.assign(state, {
    admin: true,
    email: draft(),
    ready: true,
    readyReal: true,
    readyAsks: [],
    allowed: true,
    firstName: 'דנה',
    result: { kind: 'sent', ids: ['r1'] },
    tested: true,
    throwIn: null,
    rateCalls: [],
    sendCalls: [],
    testedCalls: [],
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('POST /api/admin/emails/[id]/test', () => {
  it('is for the admin only, and reads nothing first', async () => {
    state.admin = false;
    expect((await POST(post(valid), ctx('1'))).status).toBe(401);
    expect(state.sendCalls).toHaveLength(0);
  });

  it('refuses a bad id, a bad body and a bad address with 400', async () => {
    expect((await POST(post(valid), ctx('abc'))).status).toBe(400);
    expect((await POST(post('not json'), ctx('1'))).status).toBe(400);
    expect((await POST(post({ to: 5, revision: 3 }), ctx('1'))).status).toBe(400);
    expect((await POST(post({ to: 'a@b.co', revision: 1.5 }), ctx('1'))).status).toBe(400);
    expect((await POST(post({ to: 'a@b.co' }), ctx('1'))).status).toBe(400);
    for (const to of ['nope', 'a b@c.com', '@c.com', `${'a'.repeat(250)}@b.co`]) {
      const res = await POST(post({ to, revision: 3 }), ctx('1'));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('כתובת המייל לא תקינה.');
    }
  });

  it('answers 404 when the email is missing', async () => {
    state.email = null;
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('המייל לא נמצא.');
  });

  it('refuses a non-draft with 409', async () => {
    state.email = draft({ status: 'sending' });
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('המייל כבר נשלח או נמחק.');
  });

  it('refuses a revision that is not current with 409', async () => {
    const res = await POST(post({ to: valid.to, revision: 2 }), ctx('1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('הנוסח השתנה במסך אחר. כדאי לרענן את העמוד.');
  });

  it('refuses content with problems and answers them', async () => {
    state.email = draft({ content: { ...content, buttonUrl: 'http://x.co' } });
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('יש בנוסח דברים לתקן לפני הבדיקה.');
    expect(body.problems.length).toBeGreaterThan(0);
  });

  it('refuses while a test send is not ready: the address or the unsubscribe secret is missing', async () => {
    state.ready = false;
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(SENDER_NOT_READY);
    expect(state.sendCalls).toHaveLength(0);
    expect(state.readyAsks).toEqual([{ real: false }]);
  });

  it('sends a test without the webhook secret, which only a real send needs', async () => {
    state.readyReal = false;
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(200);
    expect(state.sendCalls).toHaveLength(1);
  });

  it('counts a try against 10 per hour per email, only after every other check', async () => {
    state.ready = false;
    await POST(post(valid), ctx('1'));
    expect(state.rateCalls).toHaveLength(0);
    state.ready = true;
    await POST(post(valid), ctx('1'));
    expect(state.rateCalls).toEqual([{ scope: 'email-test', ip: '1', limit: 10, windowSeconds: 3600 }]);
  });

  it('answers 429 past the limit and sends nothing', async () => {
    state.allowed = false;
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe('אפשר לשלוח עד 10 בדיקות בשעה. כדאי לנסות שוב מאוחר יותר.');
    expect(state.sendCalls).toHaveLength(0);
  });

  it('sends one test email through the real renderer and marks the revision tested', async () => {
    const res = await POST(post({ to: '  shop@example.com ', revision: 3 }), ctx('1'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tested).toBe(true);
    expect(new Date(body.sentAt).toISOString()).toBe(body.sentAt);
    expect(state.testedCalls).toEqual([[1, 3]]);

    expect(state.sendCalls).toHaveLength(1);
    const { emails, options } = state.sendCalls[0];
    expect(emails).toHaveLength(1);
    const email = emails[0] as Record<string, string | number>;
    expect(email.to).toBe('shop@example.com');
    expect(email.toName).toBe('דנה');
    expect(email.campaignId).toBe(1);
    expect(String(email.subject).startsWith('בדיקה · פרסומת: ')).toBe(true);
    expect(email.subject).toBe('בדיקה · פרסומת: ספרים חדשים');
    expect(String(email.html)).toContain('utm_campaign=1');
    expect(String(email.html)).not.toContain('/api/email/click');
    expect(String(email.html)).toContain('/api/club/unsubscribe');
    expect(String(options.idempotencyKey)).toMatch(/^email-test\/1\/[0-9a-f-]{36}$/);
  });

  it('still answers 200 when the draft changed meanwhile', async () => {
    state.tested = false;
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tested).toBe(false);
    expect(body.sentAt).toBeTruthy();
  });

  it.each([
    [{ kind: 'invalid', message: 'x' }, 422, 'שירות המיילים לא קיבל את המייל. כדאי לבדוק את הכתובת.'],
    [{ kind: 'rate-limited' }, 409, 'שירות המיילים עמוס כרגע. כדאי לנסות שוב בעוד דקה.'],
    [{ kind: 'quota', period: 'daily' }, 409, 'נגמרה מכסת המיילים. אפשר לנסות שוב אחרי שהיא מתחדשת.'],
    [{ kind: 'auth' }, 409, 'שירות המיילים לא מחובר כרגע. צריך לבדוק את ההגדרות.'],
    [{ kind: 'not-configured' }, 409, 'שירות המיילים לא מחובר כרגע. צריך לבדוק את ההגדרות.'],
  ])('answers a refusal that sent nothing, %o, with %i and its Hebrew text, and does not mark tested', async (result, status, text) => {
    state.result = result;
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(status);
    expect((await res.json()).error).toBe(text);
    expect(state.testedCalls).toHaveLength(0);
  });

  it('answers 502 only when it is not known whether the test went out', async () => {
    state.result = { kind: 'unknown', message: 'x' };
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe('לא ברור אם המייל נשלח. כדאי לבדוק את תיבת הדואר לפני שמנסים שוב.');
    expect(state.testedCalls).toHaveLength(0);
  });

  it('logs the kind but never the address', async () => {
    state.result = { kind: 'invalid', message: 'bad shop@example.com' };
    await POST(post(valid), ctx('1'));
    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).toContain('invalid');
    expect(logged).not.toContain('shop@example.com');
  });

  it('answers 500 on a store error without leaking the address', async () => {
    state.throwIn = 'load';
    const res = await POST(post(valid), ctx('1'));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('שגיאה, כדאי לנסות שוב.');
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('dana@example.com');
  });
});
