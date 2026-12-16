// Loads the addresses that bounced before the campaign tables existed into
// email_bounces (source 'backfill'), so the first real campaign skips them.
// Idempotent: an address already there is left as it is.
//
// Source: the Resend API. Context7 (/websites/resend) shows GET /emails
// ("List Sent Emails"): up to 100 per page, cursor paging with `after` (the id
// of the last email of the page, with `has_more` saying whether another page
// follows), and a `last_event` on every email. The script keeps the recipients
// of emails whose last_event is "bounced". Context7 shows the suppression list
// only as a CLI command (`resend suppressions list --origin bounce`), with no
// documented REST endpoint, so the email list is the source. No CSV is read.
//
// Prints counts only (read, bounced, inserted, already there), never an
// address and never the key.
// Run: node --env-file=.env.local scripts/load-email-bounces.mjs
// Needs RESEND_API_KEY and DATABASE_URL in the environment.
import { pathToFileURL } from 'node:url';

const RESEND_LIST_URL = 'https://api.resend.com/emails';
const PAGE_SIZE = 100;
// Resend allows a few requests a second; stay well under it.
const PAGE_DELAY_MS = 600;
const MAX_RETRIES = 5;
const DEFAULT_RETRY_SECONDS = 1;
const INSERT_CHUNK = 1000;

/** Lowercased, trimmed, without lines that are not addresses, each once. */
export function parseAddresses(values) {
  const seen = new Set();
  for (const value of values) {
    const address = String(value ?? '').trim().toLowerCase();
    if (address.includes('@')) seen.add(address);
  }
  return [...seen];
}

/** Every recipient of the emails of one page whose last event is "bounced". */
export function bouncedAddresses(emails) {
  return emails
    .filter((email) => email.last_event === 'bounced')
    .flatMap((email) => (Array.isArray(email.to) ? email.to : []));
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPage(url, apiKey, fetchImpl, sleep) {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (response.status === 429 && attempt < MAX_RETRIES) {
      const seconds = Number(response.headers.get('retry-after')) || DEFAULT_RETRY_SECONDS;
      await sleep(seconds * 1000);
      continue;
    }
    // The body is never part of the message: it can hold an address.
    if (!response.ok) throw new Error(`Resend answered ${response.status}`);
    return response.json();
  }
}

/** Pages through every sent email. Returns how many were read and who bounced. */
export async function fetchBouncedAddresses({ apiKey, fetchImpl = fetch, sleep = defaultSleep }) {
  let read = 0;
  let after = null;
  const found = [];
  for (;;) {
    const url = `${RESEND_LIST_URL}?limit=${PAGE_SIZE}${after ? `&after=${after}` : ''}`;
    const page = await fetchPage(url, apiKey, fetchImpl, sleep);
    const data = Array.isArray(page.data) ? page.data : [];
    read += data.length;
    found.push(...bouncedAddresses(data));
    if (!page.has_more || data.length === 0) break;
    after = data[data.length - 1].id;
    await sleep(PAGE_DELAY_MS);
  }
  return { read, addresses: parseAddresses(found) };
}

/** Inserts the addresses as source 'backfill'. Returns how many were new. */
export async function insertBounces(sql, addresses) {
  let inserted = 0;
  for (let i = 0; i < addresses.length; i += INSERT_CHUNK) {
    const chunk = addresses.slice(i, i + INSERT_CHUNK);
    const rows = await sql`
      INSERT INTO email_bounces (email, source)
      SELECT unnest(${chunk}::text[]), 'backfill'
      ON CONFLICT (email) DO NOTHING
      RETURNING email`;
    inserted += rows.length;
  }
  return inserted;
}

async function main() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY not set');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL not set');
  const { neon } = await import('@neondatabase/serverless');

  const { read, addresses } = await fetchBouncedAddresses({ apiKey });
  const inserted = await insertBounces(neon(url), addresses);
  console.log(
    `Read ${read} emails, ${addresses.length} bounced addresses, ` +
      `${inserted} inserted, ${addresses.length - inserted} already there`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
