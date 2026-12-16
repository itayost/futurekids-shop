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
// Pages come newest first, and the newest decisive event of an address decides:
// "bounced" suppresses it; "delivered", "opened" or "clicked" keeps it (it is
// never inserted, even if an older email to it bounced); any other event
// ("sent", "queued", "delivery_delayed" ...) decides nothing and the next older
// email is looked at. The list cannot tell a temporary bounce from a permanent
// one, so a soft bounce that is the newest decisive event also suppresses.
// Recipients may come as `Name <email>`; the bare address is stored.
//
// The Resend team also sends for other domains, so only the emails sent from
// the shop's own domain (the domain of EMAIL_FROM) are looked at; an email from
// another domain neither suppresses an address nor keeps it.
//
// The walk stops with an error, and inserts nothing, when Resend's answers do not
// add up: more pages promised with no new cursor, more than MAX_PAGES pages, or a
// first page that comes oldest first (the newest-event rule needs newest first).
//
// Prints counts only (read, from the shop, bounced, inserted, already there),
// never an address and never the key.
// Run: node --env-file=.env.local scripts/load-email-bounces.mjs
// Needs RESEND_API_KEY (a full-access key: a sending-only key cannot list
// emails), EMAIL_FROM and DATABASE_URL in the environment.
import { pathToFileURL } from 'node:url';

const RESEND_LIST_URL = 'https://api.resend.com/emails';
const PAGE_SIZE = 100;
// Resend allows a few requests a second; stay well under it.
const PAGE_DELAY_MS = 600;
const MAX_RETRIES = 5;
const DEFAULT_RETRY_SECONDS = 1;
const INSERT_CHUNK = 1000;
// 100,000 emails at 100 a page: far more than the shop has sent, so reaching it
// means the paging went wrong, not that the list is that long.
export const MAX_PAGES = 1000;

// One-line copy of src/lib/email-campaigns/address.ts (this file runs under plain node).
const bare = (value) => (/<([^<>]*)>\s*$/.exec(value)?.[1] ?? value).trim().toLowerCase();

const KEEPING_EVENTS = new Set(['delivered', 'opened', 'clicked']);

// Copy of addressDomain in src/lib/email-campaigns/address.ts (this file runs under plain node).
/** The lowercased domain of an address, or null without a local part or a domain. */
const domainOf = (value) => {
  const address = bare(String(value ?? ''));
  const at = address.lastIndexOf('@');
  const domain = at > 0 ? address.slice(at + 1) : '';
  return domain === '' ? null : domain;
};

/** The shop's sender domain, from EMAIL_FROM. Stops with an error without one. */
export function shopDomain(env) {
  const domain = domainOf(env.EMAIL_FROM ?? '');
  if (!domain) throw new Error('EMAIL_FROM is not set or has no domain');
  return domain;
}

/** Bare, lowercased, without entries that are not addresses, each once. */
export function parseAddresses(values) {
  const seen = new Set();
  for (const value of values) {
    const address = bare(String(value ?? ''));
    if (address.includes('@')) seen.add(address);
  }
  return [...seen];
}

/**
 * Walks emails newest first and records, per address, the first decisive event
 * into `decided` (address -> true when it bounced). Returns the same map.
 */
export function decideAddresses(emails, decided = new Map()) {
  for (const email of emails) {
    const bounced = email.last_event === 'bounced';
    if (!bounced && !KEEPING_EVENTS.has(email.last_event)) continue;
    for (const address of parseAddresses(Array.isArray(email.to) ? email.to : [])) {
      if (!decided.has(address)) decided.set(address, bounced);
    }
  }
  return decided;
}

/** The addresses whose newest decisive event, among these emails, is a bounce. */
export function bouncedAddresses(emails) {
  return [...decideAddresses(emails)].filter(([, bounced]) => bounced).map(([address]) => address);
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

/** The created_at times of the page's emails that have one that parses, in page order. */
function createdTimes(emails) {
  return emails.map((email) => Date.parse(email?.created_at)).filter((time) => Number.isFinite(time));
}

/** Throws when a page with at least two dated emails comes oldest first. No address in the text. */
function checkNewestFirst(emails) {
  const times = createdTimes(emails);
  if (times.length >= 2 && times[0] < times[times.length - 1]) {
    throw new Error('Resend returned oldest first; refusing to decide');
  }
}

/** The cursor for the page after `data`; throws when it is missing or does not move. */
function nextCursor(data, previous) {
  const last = data[data.length - 1];
  const cursor = typeof last?.id === 'string' ? last.id : '';
  if (cursor === '') throw new Error('Resend promised more emails but gave no cursor; stopping');
  if (cursor === previous) throw new Error('Resend gave the same cursor twice; stopping');
  return cursor;
}

/** Pages through every sent email. Returns how many were read and who bounced. */
export async function fetchBouncedAddresses({ apiKey, ownDomain, fetchImpl = fetch, sleep = defaultSleep }) {
  const shop = typeof ownDomain === 'string' ? ownDomain.trim().toLowerCase() : '';
  if (!shop) throw new Error("The shop's sender domain is not set; refusing to read");
  let read = 0;
  let fromShop = 0;
  let after = null;
  const decided = new Map();
  for (let pages = 1; ; pages += 1) {
    const url = `${RESEND_LIST_URL}?limit=${PAGE_SIZE}${after ? `&after=${after}` : ''}`;
    const page = await fetchPage(url, apiKey, fetchImpl, sleep);
    const data = Array.isArray(page.data) ? page.data : [];
    if (pages === 1) checkNewestFirst(data);
    read += data.length;
    const own = data.filter((email) => typeof email?.from === 'string' && domainOf(email.from) === shop);
    fromShop += own.length;
    decideAddresses(own, decided);
    if (!page.has_more) break;
    if (pages >= MAX_PAGES) throw new Error(`Resend still had more emails after ${MAX_PAGES} pages; stopping`);
    after = nextCursor(data, after);
    await sleep(PAGE_DELAY_MS);
  }
  return { read, fromShop, addresses: [...decided].filter(([, bounced]) => bounced).map(([address]) => address) };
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
  const ownDomain = shopDomain(process.env);
  const { neon } = await import('@neondatabase/serverless');

  const { read, fromShop, addresses } = await fetchBouncedAddresses({ apiKey, ownDomain });
  const inserted = await insertBounces(neon(url), addresses);
  console.log(
    `Read ${read} emails, ${fromShop} from the shop's domain, ${addresses.length} bounced addresses, ` +
      `${inserted} inserted, ${addresses.length - inserted} already there`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
