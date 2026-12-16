import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const state = vi.hoisted(() => ({
  admin: true,
  fail: false,
  statements: [] as string[],
  sequences: [] as Record<string, unknown>[],
}));

vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray) => {
    const text = strings.join('?');
    state.statements.push(text);
    if (state.fail) throw new Error('connection refused');
    if (text.includes('FROM wa_cart_sequences s')) return state.sequences;
    return [];
  },
}));

import { GET } from './route';

const WEBHOOK = {
  WHATSAPP_PHONE_NUMBER_ID: '555',
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify',
  WHATSAPP_ACCESS_TOKEN: 'static-token-secret',
};

function seqRow(id: string, status: string, convertedAt: string | null, steps: unknown[]) {
  return {
    id,
    created_at: '2026-12-01T10:00:00.000Z',
    first_name: 'דנה',
    phone: '+972501234567',
    email: 'dana@example.com',
    status,
    converted_at: convertedAt,
    steps,
  };
}
const sent = (step: number, sentAt: string) => ({ step, status: 'sent', sentAt });
const dry = (step: number, sentAt: string) => ({ step, status: 'dry_run', sentAt });

beforeEach(() => {
  for (const key of Object.keys(process.env).filter((k) => k.startsWith('WHATSAPP_'))) vi.stubEnv(key, '');
  state.admin = true;
  state.fail = false;
  state.statements = [];
  state.sequences = [];
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('GET /api/admin/whatsapp/reminders', () => {
  it('returns 401 and runs no SQL when not admin', async () => {
    state.admin = false;
    const res = await GET();
    expect(res.status).toBe(401);
    expect(state.statements).toHaveLength(0);
  });

  it('counts recovered only for conversions after a sent step', async () => {
    state.sequences = [
      seqRow('1', 'converted', '2026-12-01T12:00:00.000Z', [sent(1, '2026-12-01T11:00:00.000Z')]),
      seqRow('2', 'converted', '2026-12-01T12:00:00.000Z', [sent(1, '2026-12-01T13:00:00.000Z')]),
      seqRow('3', 'converted', '2026-12-01T12:00:00.000Z', [dry(1, '2026-12-01T11:00:00.000Z')]),
      seqRow('4', 'active', null, [sent(1, '2026-12-01T11:00:00.000Z'), sent(2, '2026-12-01T12:00:00.000Z')]),
    ];
    const body = await (await GET()).json();
    expect(body.stats).toEqual({ started: 4, sent: 4, recovered: 1 });
  });

  it('maps rows to the admin shape', async () => {
    state.sequences = [
      seqRow('7', 'active', null, [sent(1, '2026-12-01T11:00:00.000Z'), dry(2, '2026-12-01T12:00:00.000Z')]),
    ];
    const body = await (await GET()).json();
    const row = body.sequences[0];
    expect(row.id).toBe(7);
    expect(row.createdAt).toBe('2026-12-01T10:00:00.000Z');
    expect(row.convertedAt).toBeNull();
    expect(row.firstName).toBe('דנה');
    expect(row.steps.map((s: { step: number }) => s.step)).toEqual([1, 2]);
    expect(row.steps[1]).toEqual({ step: 2, status: 'dry_run', sentAt: '2026-12-01T12:00:00.000Z' });
    expect(row.nextDueAt).toBeNull();
  });

  it('says when a waiting reminder goes out', async () => {
    state.sequences = [{ ...seqRow('8', 'active', null, []), next_due_at: new Date('2026-12-01T10:15:00.000Z') }];
    const { sequences } = await (await GET()).json();
    expect(sequences[0].nextDueAt).toBe('2026-12-01T10:15:00.000Z');
  });

  it('keeps to the last 30 days', async () => {
    await GET();
    expect(state.statements).toHaveLength(1);
    expect(state.statements[0]).toContain("s.created_at >= NOW() - interval '30 days'");
  });

  it.each([
    ['off', {}],
    ['off', { ...WEBHOOK, WHATSAPP_CART_TEMPLATE_STEP1: '' }],
    ['practice', { ...WEBHOOK, WHATSAPP_CART_TEMPLATE_STEP1: 'cart_1' }],
    ['on', { ...WEBHOOK, WHATSAPP_CART_TEMPLATE_STEP1: 'cart_1', WHATSAPP_DRY_RUN: 'false' }],
  ])('says whether reminders go out: %s', async (mode, env) => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    expect((await (await GET()).json()).mode).toBe(mode);
  });

  it('returns a Hebrew 500 and logs no phone or email on DB failure', async () => {
    state.fail = true;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'שגיאה בטעינת נתוני הוואטסאפ' });
    expect(spy).toHaveBeenCalledTimes(1);
    const logged = spy.mock.calls.flat().join(' ');
    expect(logged).not.toContain('+972501234567');
    expect(logged).not.toContain('a@b.co');
  });
});
