import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECKOUT_CONSENT_TEXT } from '@/lib/whatsapp/consent-text';
import { startCartSequence, withdrawCartSequenceConsent } from './intake';
import type { CartSequenceRepository, NewSequence } from './store';

interface Row extends NewSequence {
  id: number;
  status: 'active' | 'done';
}

function createFake(options: { dropInserts?: boolean } = {}) {
  const rows: Row[] = [];
  const repository = {
    async insert(s: NewSequence) {
      if (options.dropInserts) return null;
      if (rows.some((r) => r.phone === s.phone && r.status === 'active')) return null;
      const id = rows.length + 1;
      rows.push({ ...s, id, status: 'active' });
      return id;
    },
    async activeIdForPhone(phone: string) {
      return rows.find((r) => r.phone === phone && r.status === 'active')?.id ?? null;
    },
    async refresh(id: number, r: { orderId: string; email: string; firstName: string; items: NewSequence['items'] }) {
      const row = rows.find((x) => x.id === id);
      if (row) Object.assign(row, r);
    },
    async startedWithinCooldown(phone: string, now: Date) {
      return rows.some((r) => r.phone === phone && r.createdAt.getTime() > now.getTime() - 24 * 3_600_000);
    },
  };
  return { rows, repository: repository as unknown as CartSequenceRepository };
}

const input = {
  orderId: 'order-1',
  rawPhone: '050-123-4567',
  email: 'a@example.com',
  firstName: 'Dana',
  items: [{ productId: 'ai-book', quantity: 1 }],
  consent: true,
  createdAt: new Date('2026-12-08T10:00:00Z'),
};

describe('startCartSequence', () => {
  let fake: ReturnType<typeof createFake>;
  let deps: { repository: CartSequenceRepository; newToken: () => string };
  beforeEach(() => {
    fake = createFake();
    deps = { repository: fake.repository, newToken: () => 'token-1' };
  });

  it('does nothing without consent', async () => {
    expect(await startCartSequence({ ...input, consent: false }, deps)).toBe('no-consent');
    expect(fake.rows).toHaveLength(0);
  });

  it('does nothing for a landline', async () => {
    expect(await startCartSequence({ ...input, rawPhone: '03-5551234' }, deps)).toBe('invalid-phone');
    expect(fake.rows).toHaveLength(0);
  });

  it('starts with step 1 due 15 minutes after the order', async () => {
    expect(await startCartSequence(input, deps)).toBe('started');
    expect(fake.rows[0]).toMatchObject({
      phone: '+972501234567',
      consentText: CHECKOUT_CONSENT_TEXT,
      restoreToken: 'token-1',
      createdAt: input.createdAt,
      nextDueAt: new Date(input.createdAt.getTime() + 15 * 60_000),
    });
  });

  it('a second checkout refreshes the active sequence and keeps its token', async () => {
    await startCartSequence(input, deps);
    const token = fake.rows[0].restoreToken;
    const outcome = await startCartSequence(
      { ...input, orderId: 'order-2', items: [{ productId: 'ai-book', quantity: 2 }] },
      { ...deps, newToken: () => 'token-2' },
    );
    expect(outcome).toBe('refreshed');
    expect(fake.rows).toHaveLength(1);
    expect(fake.rows[0]).toMatchObject({ orderId: 'order-2', restoreToken: token });
  });

  it('respects the 24 hour cooldown once the last sequence has finished', async () => {
    await startCartSequence(input, deps);
    fake.rows[0].status = 'done';
    const later = new Date(input.createdAt.getTime() + 3_600_000);
    expect(await startCartSequence({ ...input, orderId: 'order-2', createdAt: later }, deps)).toBe('cooldown');
    expect(fake.rows).toHaveLength(1);
  });

  it('starts again after the cooldown has passed', async () => {
    await startCartSequence(input, deps);
    fake.rows[0].status = 'done';
    const later = new Date(input.createdAt.getTime() + 25 * 3_600_000);
    expect(await startCartSequence({ ...input, orderId: 'order-2', createdAt: later }, deps)).toBe('started');
  });

  it('a lost insert race refreshes the winner instead', async () => {
    const racing = createFake();
    let first = true;
    const repository = {
      ...racing.repository,
      async activeIdForPhone(phone: string) {
        if (first) {
          first = false;
          return null;
        }
        return racing.repository.activeIdForPhone(phone);
      },
    } as CartSequenceRepository;
    racing.rows.push({
      ...input,
      id: 1,
      phone: '+972501234567',
      restoreToken: 'winner',
      consentText: CHECKOUT_CONSENT_TEXT,
      nextDueAt: input.createdAt,
      status: 'active',
    });
    const cooldownFree = { ...repository, startedWithinCooldown: async () => false } as CartSequenceRepository;
    expect(await startCartSequence({ ...input, orderId: 'order-2' }, { repository: cooldownFree })).toBe('refreshed');
    expect(racing.rows[0]).toMatchObject({ orderId: 'order-2', restoreToken: 'winner' });
  });

  it('throws when the insert conflicts but no active sequence exists', async () => {
    const broken = createFake({ dropInserts: true });
    await expect(startCartSequence(input, { repository: broken.repository })).rejects.toThrow(
      'cart sequence insert conflicted but no active sequence exists',
    );
  });
});

describe('withdrawCartSequenceConsent', () => {
  const EMAIL = 'dana@example.test';

  it('cancels nothing and asks nothing for a phone that is not an Israeli mobile', async () => {
    const cancelActiveForContact = vi.fn(async () => 1);
    const deps = { repository: { cancelActiveForContact } };
    expect(await withdrawCartSequenceConsent('03-5551234', EMAIL, deps)).toBe(0);
    expect(await withdrawCartSequenceConsent('', EMAIL, deps)).toBe(0);
    expect(cancelActiveForContact).not.toHaveBeenCalled();
  });

  it('cancels nothing and asks nothing without an email', async () => {
    const cancelActiveForContact = vi.fn(async () => 1);
    const deps = { repository: { cancelActiveForContact } };
    expect(await withdrawCartSequenceConsent('050-123-4567', '', deps)).toBe(0);
    expect(await withdrawCartSequenceConsent('050-123-4567', '   ', deps)).toBe(0);
    expect(cancelActiveForContact).not.toHaveBeenCalled();
  });

  it('cancels the series of that phone and email only, and returns how many', async () => {
    const cancelActiveForContact = vi.fn(async () => 1);
    const deps = { repository: { cancelActiveForContact } };
    expect(await withdrawCartSequenceConsent('050-123-4567', ' Dana@Example.TEST ', deps)).toBe(1);
    expect(cancelActiveForContact).toHaveBeenCalledWith(
      '+972501234567',
      'dana@example.test',
      'consent withdrawn at checkout',
    );
  });
});
