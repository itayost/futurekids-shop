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

  async function orderReminderQuery() {
    const response = await run();
    expect(response.status).toBe(200);
    const query = db.statements.find(
      (s) => s.text.includes('FROM orders o') && s.text.includes('DISTINCT ON')
    );
    expect(query).toBeDefined();
    return query!.text;
  }

  it('emails unpaid orders whether or not the customer got a WhatsApp reminder', async () => {
    expect(await orderReminderQuery()).not.toContain('wa_cart_sequence');
  });

  it('skips a customer who bought since, by email or phone, even once the order has shipped', async () => {
    const query = await orderReminderQuery();
    expect(query).toContain("paid.status IN ('PAID', 'SHIPPED', 'DELIVERED')");
    expect(query).toContain('paid.created_at >= o.created_at OR paid.paid_at >= o.created_at');
    expect(query).toContain('LOWER(paid.email) = LOWER(o.email)');
    expect(query).toContain('regexp_replace(paid.phone');
  });

  it('sends one reminder to a customer with several unpaid orders', async () => {
    const query = await orderReminderQuery();
    expect(query).toContain('LOWER(reminded.email) = LOWER(o.email)');
    expect(query).toContain("reminded.reminder_sent_at >= NOW() - interval '7 days'");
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
