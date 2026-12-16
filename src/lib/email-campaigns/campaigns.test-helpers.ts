import { beforeAll, beforeEach } from 'vitest';
import type { EmailContent } from './types';

type TestDb = Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>;
let current: TestDb | null = null;

/** The tagged `sql` of the in-memory database; '@/lib/db' is mocked to this. */
export const sql = (s: TemplateStringsArray, ...v: unknown[]) => current!.sql(s, ...v);

/** One in-memory database per test file, emptied before every test. */
export function useEmailDb(): void {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    current = await createTestDb();
  });
  beforeEach(async () => {
    await current!.clear();
  });
}

export const DEFAULT_CONTENT: EmailContent = {
  name: 'מבצע חורף',
  subject: 'ספרים חדשים לחורף',
  preheader: 'כל מה שחדש',
  headline: 'ספרים חדשים',
  body: 'שלום, יש לנו ספרים חדשים.',
  buttonLabel: 'לחנות',
  buttonUrl: 'https://kidcode.org.il/shop',
  imageUrl: null,
};

/** Adds a club member; the address is stored lowercased. */
export async function addMember(
  email: string,
  firstName = '',
  opts: { unsubscribed?: boolean } = {},
): Promise<void> {
  await sql`
    INSERT INTO club_members (email, first_name, unsubscribed_at)
    VALUES (${email.toLowerCase()}, ${firstName}, ${opts.unsubscribed ? new Date().toISOString() : null})`;
}

/** Adds a minimal order with the given status. */
export async function addOrder(email: string, status: string): Promise<void> {
  await sql`INSERT INTO orders (email, status) VALUES (${email}, ${status})`;
}

export async function addBounce(email: string): Promise<void> {
  await sql`INSERT INTO email_bounces (email, source) VALUES (${email.toLowerCase()}, 'test')`;
}

/** Inserts a draft row directly, over a complete default content. Returns its id. */
export async function addDraft(content: Partial<EmailContent> = {}): Promise<number> {
  const c = { ...DEFAULT_CONTENT, ...content };
  const rows = await sql`
    INSERT INTO email_campaigns (name, subject, preheader, headline, body, button_label, button_url, image_url, status)
    VALUES (${c.name}, ${c.subject}, ${c.preheader}, ${c.headline}, ${c.body}, ${c.buttonLabel}, ${c.buttonUrl},
            ${c.imageUrl}, 'draft')
    RETURNING id`;
  return Number(rows[0].id);
}

/** The raw recipient row, or undefined. */
export async function recipientRow(campaignId: number, email: string) {
  const rows = await sql`SELECT * FROM email_campaign_recipients WHERE campaign_id = ${campaignId} AND email = ${email}`;
  return rows[0];
}

/** Adds `count` club members m000@x.test, m001@x.test, ... in one statement. Returns their addresses. */
export async function addMembers(count: number): Promise<string[]> {
  const emails = Array.from({ length: count }, (_, i) => `m${String(i).padStart(3, '0')}@x.test`);
  await sql`INSERT INTO club_members (email) SELECT unnest(${emails}::text[])`;
  return emails;
}

/** The raw campaign row. */
export async function campaignRow(id: number) {
  const rows = await sql`SELECT * FROM email_campaigns WHERE id = ${id}`;
  return rows[0];
}

/**
 * A tested draft started for an audience of `count` people. Fails the test setup
 * when it did not start.
 */
export async function startEmail(
  count: number,
  opts: { audience?: 'all' | 'non_buyers'; dryRun?: boolean } = {},
): Promise<number> {
  // Imported late: './campaigns' needs the '@/lib/db' mock, which imports this file.
  const { startCampaign } = await import('./campaigns');
  const { markTested } = await import('./drafts');
  const id = await addDraft();
  await markTested(id, 1);
  const started = await startCampaign({
    id,
    audience: opts.audience ?? 'all',
    confirmedCount: count,
    revision: 1,
    dryRun: opts.dryRun ?? false,
  });
  if (!started) throw new Error('test setup: campaign was not started');
  return id;
}
