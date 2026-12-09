import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({ statements: [] as { text: string; values: unknown[] }[] }));

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    db.statements.push({ text: strings.join('?'), values });
    return [];
  },
}));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn(async () => true) }));
vi.mock('@/lib/send-welcome-email', () => ({ sendWelcomeEmail: vi.fn(async () => true) }));
vi.mock('@/lib/quiet-hours', () => ({ isQuietHours: () => false }));

import { GET } from './route';

const SECRET = 'test-cron-secret';

describe('cart reminders cron and WhatsApp', () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    db.statements = [];
    process.env.CRON_SECRET = SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  async function run() {
    return GET(
      new NextRequest('http://localhost/api/cron/cart-reminders', {
        headers: { authorization: `Bearer ${SECRET}` },
      })
    );
  }

  it('skips orders with a running or delivered WhatsApp series in the order reminder query', async () => {
    const response = await run();
    const body = await response.json();

    const phase1 = db.statements.find(
      (s) => s.text.includes('FROM orders o') && s.text.includes('DISTINCT ON')
    );
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ sent: 0, cartSent: 0 });
    expect(phase1).toBeDefined();
    expect(phase1!.text).toContain('NOT EXISTS');
    expect(phase1!.text).toContain('FROM wa_cart_sequences s');
    expect(phase1!.text).toContain('s.order_id = o.id::text');
    expect(phase1!.text).toContain("s.status = 'active'");
    expect(phase1!.text).toContain('FROM wa_cart_sequence_messages msg');
    expect(phase1!.text).toContain("msg.status = 'sent'");
  });

  it('skips member carts whose email got a sent WhatsApp step in the last 7 days', async () => {
    await run();

    const phase2 = db.statements.find((s) => s.text.includes('FROM member_carts mc'));
    expect(phase2).toBeDefined();
    expect(phase2!.text).toContain('FROM wa_cart_sequence_messages');
    expect(phase2!.text).toContain("msg.status = 'sent'");
    expect(phase2!.text).toContain("interval '7 days'");
    expect(phase2!.text).not.toContain('dry_run');
  });
});
