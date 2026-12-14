import { beforeAll, beforeEach } from 'vitest';

type TestDb = Awaited<ReturnType<typeof import('@/test/pg').createTestDb>>;
let current: TestDb | null = null;

export const A = '+972501111111';
export const B = '+972502222222';
export const C = '+972503333333';
export const D = '+972504444444';
export const E = '+972505555555';
export const F = '+972506666666';

/** The tagged `sql` of the in-memory database; '@/lib/db' is mocked to this. */
export const sql = (s: TemplateStringsArray, ...v: unknown[]) => current!.sql(s, ...v);

/** One in-memory database per test file, emptied before every test. */
export function useCampaignDb(): void {
  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    current = await createTestDb();
  });
  beforeEach(async () => {
    await current!.clear();
  });
}

export async function addMessage(name: string, status = 'approved', usesName = true): Promise<number> {
  const rows = await sql`
    INSERT INTO wa_templates (name, title, body, uses_name, image_url, status)
    VALUES (${name}, ${'title ' + name}, 'body', ${usesName}, ${'https://blob.example.test/' + name + '.png'}, ${status})
    RETURNING id`;
  return Number(rows[0].id);
}

export async function addPeople(...phones: string[]): Promise<void> {
  for (const phone of phones) {
    await sql`INSERT INTO wa_subscribers (phone, first_name, email, consent_text)
              VALUES (${phone}, ${'n' + phone.slice(-2)}, ${phone + '@x.test'}, 'consent')`;
  }
}

export const optOut = (phone: string) => sql`INSERT INTO wa_opt_outs (phone, reason) VALUES (${phone}, 'test')`;

export async function statusOf(campaignId: number, phone: string): Promise<string> {
  const rows = await sql`SELECT status FROM campaign_recipients WHERE campaign_id = ${campaignId} AND phone = ${phone}`;
  return rows[0].status as string;
}

export async function row(campaignId: number, phone: string) {
  return (await sql`SELECT * FROM campaign_recipients WHERE campaign_id = ${campaignId} AND phone = ${phone}`)[0];
}

export async function phonesOf(campaignId: number): Promise<string[]> {
  const rows = await sql`SELECT phone FROM campaign_recipients WHERE campaign_id = ${campaignId} ORDER BY phone`;
  return rows.map((r) => r.phone as string);
}

/** Creates a campaign for the whole current audience, failing the test setup if nothing was created. */
export async function start(messageId: number, count: number, dryRun = false): Promise<number> {
  // Imported late: './campaigns' needs the '@/lib/db' mock, which imports this file.
  const { createCampaign } = await import('./campaigns');
  const id = await createCampaign({ messageId, confirmedCount: count, dryRun });
  if (id === null) throw new Error('test setup: campaign was not created');
  return id;
}

/** Starts a real campaign and sends it to everyone; each person's message id is `wamid.<phone>`. */
export async function sendToAll(name: string, phones: string[]): Promise<{ id: number; m: number }> {
  const { claimNext, markSent } = await import('./campaigns');
  const m = await addMessage(name);
  await addPeople(...phones);
  const id = await start(m, phones.length);
  for (let i = 0; i < phones.length; i++) {
    const claimed = (await claimNext(false))!;
    await markSent(claimed, 'wamid.' + claimed.phone);
  }
  return { id, m };
}
