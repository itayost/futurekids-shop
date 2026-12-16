import { NextRequest } from 'next/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POPUP_PHONE_ERROR } from '@/lib/whatsapp/consent-text';

const db = vi.hoisted(() => ({
  current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>,
  statements: [] as string[],
}));
vi.mock('@/lib/db', () => ({
  sql: (s: TemplateStringsArray, ...v: unknown[]) => {
    db.statements.push(s.join('?'));
    return db.current!.sql(s, ...v);
  },
}));
vi.mock('@/lib/send-welcome-email', () => ({ sendWelcomeEmail: vi.fn().mockResolvedValue(true) }));
vi.mock('@/lib/rate-limit', () => ({
  clientIp: () => '1.2.3.4',
  rateLimitAllows: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/lib/wa-marketing/subscribers', () => ({ saveSubscriber: vi.fn() }));

import { saveSubscriber } from '@/lib/wa-marketing/subscribers';
import { POST } from './route';

const saveMock = vi.mocked(saveSubscriber);

function post(body: Record<string, unknown>) {
  return POST(
    new NextRequest('http://localhost/api/club/subscribe', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );
}

describe('POST /api/club/subscribe phone handling', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
    db.statements.length = 0;
    saveMock.mockReset();
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => errorSpy.mockRestore());

  const errorLog = () => errorSpy.mock.calls.flat().map(String).join('\n');

  it.each(['050-123-4567', '+972 50 123 4567', '0501234567'])('accepts %s', async (phone) => {
    expect((await post({ email: 'a@b.test', phone })).status).toBe(200);
    expect(saveMock).toHaveBeenCalledWith({ phone: '+972501234567', firstName: '', email: 'a@b.test' });
  });

  it.each(['03-1234567', '050123', 'abc'])('refuses %s before writing anything', async (phone) => {
    const res = await post({ email: 'a@b.test', phone });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe(POPUP_PHONE_ERROR);
    expect(db.statements).toEqual([]);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('refuses a phone that is not text', async () => {
    const res = await post({ email: 'a@b.test', phone: 501234567 });
    expect(res.status).toBe(400);
    expect(db.statements).toEqual([]);
  });

  it.each([undefined, '', '   '])('joins without a phone (%s)', async (phone) => {
    const res = await post({ email: 'a@b.test', phone });
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('passes the first name and lower-cased email to the store', async () => {
    await post({ email: 'A@B.test', firstName: ' דנה ', phone: '0501234567' });
    expect(saveMock).toHaveBeenCalledWith({ phone: '+972501234567', firstName: 'דנה', email: 'a@b.test' });
  });

  it('still joins and returns the same answer when saving the phone fails', async () => {
    const plain = await (await post({ email: 'x@b.test' })).json();
    saveMock.mockRejectedValueOnce(new Error('insert +972501234567 failed'));
    const res = await post({ email: 'x@b.test', phone: '0501234567' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(plain);
    expect(errorLog()).not.toContain('972501234567');
    expect(errorLog()).not.toContain('0501234567');
    expect(errorLog()).toContain('+97250***567');
    expect(await db.current!.sql`SELECT email FROM club_members WHERE email = ${'x@b.test'}`).toHaveLength(1);
  });

  it('a filled honeypot saves no phone', async () => {
    const res = await post({ email: 'a@b.test', phone: '0501234567', website: 'x' });
    expect(res.status).toBe(200);
    expect(saveMock).not.toHaveBeenCalled();
    expect(db.statements).toEqual([]);
  });
});
