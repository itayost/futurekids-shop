// Adds a list of people who agreed to the shop's emails to the club, from a CSV
// with a name column and an email column (no header needed).
//
// Never changes a row that exists: someone who unsubscribed stays unsubscribed,
// and a member keeps their own name. Addresses are compared trimmed and
// lowercased, as the campaigns compare them.
//
// welcome_sent_at is set to the epoch: the hourly cron sends the welcome email
// with the coupon to every member where it is NULL, and an old date still lets a
// real sign-up later get theirs.
//
// All the rows of one import share one created_at, printed at the end, so they
// can be told apart from people who signed up on the site.
//
// Prints counts and domains, never a name or an address. The CSV holds personal
// details: keep it out of the repository.
// Run: node --env-file=.env.local scripts/import-club-members.mjs <file.csv>
// That only counts. Add --apply to write.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const MAX_EMAIL_LENGTH = 254;
const MAX_NAME_LENGTH = 100;

const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;

// Invisible direction marks that come along when Hebrew is copied from a mail client.
const DIRECTION_MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

// Endings and domains that are a slip of the hand and would only bounce. They are
// skipped and not corrected: a guess could reach a stranger.
const BROKEN_ENDING = /\.(con|cim|coma|comm|comcom|coil|ci\.il|com\.com)$/;
const BROKEN_DOMAINS = new Set([
  'gmai.com', 'gmial.com', 'gamail.com', 'gmsil.com', 'glail.com', 'gmail.co', 'gmail.co.il', 'mail.hujii.ac.il',
]);

const TITLE = /^(ד["״']?ר['׳]?|פרופ['׳]?|dr\.?|prof\.?|מר|גב['׳]?)$/i;

const clean = (value) => String(value ?? '').replace(DIRECTION_MARKS, '').trim();

/** Rows of cells. Handles quoted cells, doubled quotes and line breaks inside quotes. */
export function parseCsv(file) {
  const text = file.replace(/^\ufeff/, ''); // Excel's mark would hide an opening quote
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length > 0) rows.push([...row, cell]);
  return rows;
}

/** The word an email can greet with, or null when the name gives none. */
export function firstNameOf(fullName) {
  const words = clean(fullName).split(/\s+/).filter((word) => word !== '' && !TITLE.test(word));
  const first = words[0] ?? '';
  const isName = first.length >= 2 && first.length <= MAX_NAME_LENGTH && !/[\d@]/.test(first);
  return isName ? first : null;
}

/** The people to add, each address once, and what was left out. */
export function readPeople(text) {
  const people = new Map();
  const skipped = { invalid: 0, broken: {}, repeated: 0 };
  for (const cells of parseCsv(text)) {
    const at = cells.findIndex((cell) => cell.includes('@'));
    if (at < 0) continue; // a header or an empty line
    const email = clean(cells[at]).toLowerCase();
    if (!EMAIL.test(email) || email.length > MAX_EMAIL_LENGTH) {
      skipped.invalid += 1;
      continue;
    }
    const domain = email.slice(email.lastIndexOf('@') + 1);
    if (BROKEN_ENDING.test(domain) || BROKEN_DOMAINS.has(domain)) {
      skipped.broken[domain] = (skipped.broken[domain] ?? 0) + 1;
      continue;
    }
    const firstName = firstNameOf(cells.find((_, i) => i !== at));
    if (people.has(email)) {
      skipped.repeated += 1;
      people.set(email, people.get(email) ?? firstName);
    } else people.set(email, firstName);
  }
  return { people: [...people].map(([email, firstName]) => ({ email, firstName })), skipped };
}

/** How many of the people are new, are members already, or refused emails or bounced. */
export async function compare(sql, people) {
  const rows = await sql`
    WITH list AS (SELECT unnest(${people.map((p) => p.email)}::text[]) AS email),
    known AS (
      SELECT LOWER(TRIM(email)) AS email, bool_or(unsubscribed_at IS NOT NULL) AS refused
      FROM club_members GROUP BY 1
    )
    SELECT count(*) FILTER (WHERE k.email IS NULL) AS fresh,
           count(*) FILTER (WHERE k.refused = false) AS members,
           count(*) FILTER (WHERE k.refused) AS refused,
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM email_bounces b WHERE LOWER(TRIM(b.email)) = list.email)) AS bounced
    FROM list LEFT JOIN known k ON k.email = list.email`;
  const r = rows[0];
  return { fresh: Number(r.fresh), members: Number(r.members), refused: Number(r.refused), bounced: Number(r.bounced) };
}

/** One statement, so either everyone is added or nobody. Returns how many, and their shared created_at. */
export async function addPeople(sql, people) {
  const rows = await sql`
    INSERT INTO club_members (email, first_name, welcome_sent_at)
    SELECT v.email, v.first_name, 'epoch'::timestamptz
    FROM unnest(${people.map((p) => p.email)}::text[], ${people.map((p) => p.firstName)}::text[]) AS v(email, first_name)
    WHERE NOT EXISTS (SELECT 1 FROM club_members m WHERE LOWER(TRIM(m.email)) = v.email)
    ON CONFLICT (email) DO NOTHING
    RETURNING created_at::text AS created_at`;
  return { added: rows.length, createdAt: rows[0]?.created_at ?? null };
}

async function main() {
  const file = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
  if (!file) throw new Error('Usage: import-club-members.mjs <file.csv> [--apply]');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL not set');
  const { neon } = await import('@neondatabase/serverless');
  const sql = neon(url);

  const { people, skipped } = readPeople(await readFile(file, 'utf8'));
  if (people.length === 0) throw new Error('No addresses found in the file');
  const found = await compare(sql, people);
  console.log(`In the file: ${people.length} addresses (${skipped.repeated} repeats, ${skipped.invalid} not an address)`);
  console.log(`Skipped, broken domain: ${JSON.stringify(skipped.broken)}`);
  console.log(`New: ${found.fresh}. Members already: ${found.members}. Unsubscribed, stay out: ${found.refused}. Bounced before: ${found.bounced}.`);
  if (!process.argv.includes('--apply')) {
    console.log('Nothing was written. Add --apply to add the new ones.');
    return;
  }
  const { added, createdAt } = await addPeople(sql, people);
  console.log(`Added ${added}. Their created_at: ${createdAt ?? 'none'}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
