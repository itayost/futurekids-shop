# WhatsApp Stage 2 (marketing list, messages and campaigns) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The club popup collects WhatsApp numbers with consent, and the client writes her own messages, gets them approved by Meta and sends them to that list from the admin, without a developer.

**Architecture:** Everything lives in the KidCode app, next to stage 1. New code sits in `src/lib/wa-marketing/` (pure rules, stores, the send loop) and reuses stage 1's token, client, phone, opt-out and quiet-hours modules in `src/lib/whatsapp/`. A per-minute cron claims one recipient at a time with a single SQL statement and sends. It ships in two releases: the list first (tasks 1 to 5), because it starts empty and every week without it is lost sign-ups, then messages and campaigns (tasks 6 to 15).

**Tech Stack:** Next.js 16.0.10 (App Router, `params` are Promises), React 19.2, Neon Postgres via `sql` from `@/lib/db` (one statement per call, no transactions), Vitest 4, Meta Graph `v23.0`. New: `@vercel/blob` (2.x, message images) and, for tests only, `@electric-sql/pglite` (0.6.x, an in-memory Postgres).

**Spec:** `docs/superpowers/specs/2026-12-08-whatsapp-automation-design.md`, order of work items 6 to 8. "Decisions made here" below changes the spec in seven places; Task 1 writes them into it.

## Global Constraints

- This repository is public. No secrets, account ids, client names, or any mention of the private reference project's name, path or client in code, comments, commits or PRs. The reference project is optional reading; this plan does not depend on it.
- No secrets in code, logs or fixtures. Env var names only. No access token in a URL: it goes in the `Authorization` header.
- Never log a full phone number or email. Use `maskPhone()` for phones and `describeError()` (`src/lib/cart-sequence/redact.ts`) for errors and stored notes.
- No test touches a real database or Meta. `.env.local` points at the production database: never run anything with it. Scripts that change tables are run by a human, once.
- Never a message to a number on `wa_opt_outs` or a number not in `wa_subscribers`. Never the same message twice to one number. Nothing during `isWhatsAppQuietHours` (21:00 to 08:00, and Friday 16:00 to Saturday 21:30, Israel time).
- `WHATSAPP_DRY_RUN`: only the exact value `false` sends to people. It is shared with the cart reminders.
- Pace 30 sends a minute (`CAMPAIGN_SEND_RATE_PER_MINUTE`, default 30). Daily cap `CAMPAIGN_DAILY_CAP`, default 200, over a rolling 24 hours: Meta starts a business at 250 people in a moving 24 hours, and the cart reminders share that limit.
- Meta limits: body 1,024 characters, button label 25, button URL 2,000, a variable may not open or close the body, URL buttons come before quick replies. Image JPEG or PNG, at most 4,000,000 bytes (a Vercel Function accepts a 4.5 MB request).
- Phones are E.164 (`+9725XXXXXXXX`), through `normalizeIsraeliMobile`. Emails are stored lower-cased.
- WhatsApp never fails a club sign-up: if saving the phone fails, it is logged and the sign-up and coupon still work.
- Hebrew UI, `dir="rtl"`, in the style of `src/app/admin/members/page.tsx`. Phones and emails render with `dir="ltr"`. Every input has an `aria-label` or a label.
- Immutable updates, files under 400 lines, no emojis in code, comments or docs. Commits are `<type>: <description>` with no attribution lines.

## Decisions made here

Each changes or fills in the spec. They are this plan's calls, for the user to correct.

1. **The "הסרה מרשימה" button is always on.** The spec says both "on by default" and "on every template". The editor shows it as fixed.
2. **A message never goes twice to the same number, even in a later campaign.** Sending the same message again reaches only people who joined since, or whose earlier copy failed.
3. **An unknown outcome is never retried.** After a timeout nobody knows whether Meta accepted the message. The person is marked "לא ידוע" and skipped for good.
4. **An account problem pauses the campaign instead of failing everyone.** For example, with no payment method on the WhatsApp account, the first refusal pauses it, and "המשך" picks up from the same person.
5. **Meta's `failed` delivery reports are read.** The spec ignores all statuses at launch, but some refusals, including the per-person marketing limit (131049), arrive only that way, and the page would say "נשלח" for messages that never arrived. Delivered and read reports stay ignored.
6. **Two small additions:** a pause button, and a test send of an approved message to one number that is already on the list, so she sees it on her phone before everyone does.
7. **One "וואטסאפ" link in the admin header, with four tabs inside**, instead of a header link for each page.

Sending a message for Meta's approval is real even in dry run: it reaches nobody, and approval can take a day.

**Accepted risk, approved in the spec:** the popup is an open form, so anyone can type someone else's number, and that also clears an earlier opt-out. What limits it: 10 sign-ups an hour per address, and an opt-out button on every message.

## Review Focus

1. **No payment method on the WhatsApp account** (code 131042, the state today). The campaign pauses after one refusal, nobody is marked failed, and resuming continues. Tests in Tasks 11 and 14.
2. **Meta times out, or the function dies in the middle of a send.** That person is never messaged again for this message, and the page says the outcome is unknown. Tests in Tasks 10 and 11.
3. **`WHATSAPP_DRY_RUN` is switched while a campaign is running.** A trial campaign never turns into a real one, and the other way round. Test in Task 10.
4. **A double click on send, or two open tabs.** One campaign, one message per person. Test in Task 10.
5. **Phones typed the way people type them** (`050-123-4567`, `+972 50 123 4567`, a landline, a half number). The first two join; the others get the error with everything they typed still there; an empty phone always joins. Tests in Task 2.

## File Structure

| File | Responsibility |
|------|----------------|
| `scripts/whatsapp-marketing-schema.mjs` | The stage 2 tables as an array of statements, shared by the script and the tests |
| `scripts/create-whatsapp-marketing-tables.mjs` | Runs them against `DATABASE_URL`, by hand |
| `src/test/pg.ts` | In-memory Postgres with those tables, behind the same `sql` tag |
| `src/lib/wa-marketing/subscribers.ts` | Save and list WhatsApp subscribers |
| `src/lib/wa-marketing/compose.ts` | Pure message rules: checks, name placeholder, template name |
| `src/lib/wa-marketing/messages.ts` | `wa_templates` store and the status sync from Meta |
| `src/lib/wa-marketing/submit.ts`, `images.ts` | One message to Meta; image checks and Blob upload |
| `src/lib/wa-marketing/failures.ts` | What each send failure means for the person and the campaign |
| `src/lib/wa-marketing/campaigns.ts`, `drain.ts` | Campaign SQL; the per-minute send loop |
| `src/lib/wa-marketing/types.ts` | Types shared by the API routes and the admin pages |
| `src/lib/whatsapp/graph.ts` | One place that calls Graph: token, timeout, error codes |
| `src/lib/whatsapp/account-status.ts`, `template-api.ts` | Read the number's state; list, create and upload for templates |
| `src/lib/whatsapp/first-name.ts` | The name parameter, moved out of the reminder loop |
| `src/app/api/admin/whatsapp/{subscribers,connection,messages,campaigns}/` | Admin APIs, all behind `isAdmin()` |
| `src/app/admin/whatsapp/{subscribers,messages,messages/new,campaigns}/page.tsx` | Admin pages |
| `src/components/admin/whatsapp/` | `WhatsappNav`, `ConnectionStrip`, `MessagePreview`, `SendConfirm` |
| `src/app/api/cron/wa-drain-campaigns/route.ts` | The cron entry |

---

# Release 1: the list

### Task 1: Tables and a real Postgres for tests

**Files:**
- Create: `scripts/whatsapp-marketing-schema.mjs`, `scripts/create-whatsapp-marketing-tables.mjs`, `src/test/pg.ts`
- Modify: the spec (the seven decisions above), `package.json` (`npm i -D @electric-sql/pglite`)
- Test: `src/test/pg.test.ts`

**Interfaces:**
- Produces: `MARKETING_SCHEMA: string[]`, and
  `createTestDb(): Promise<{ sql: TaggedSql; exec(text: string): Promise<void>; clear(): Promise<void> }>`, where `TaggedSql` has the call shape of `sql` in `@/lib/db`. It creates the stage 2 tables plus minimal copies of `wa_opt_outs`, `wa_cart_sequences`, `club_members` and `member_carts`. `clear()` empties every table.
- Tests that use it mock the database this way:

```ts
const db = vi.hoisted(() => ({ current: null as null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>> }));
vi.mock('@/lib/db', () => ({ sql: (s: TemplateStringsArray, ...v: unknown[]) => db.current!.sql(s, ...v) }));
```

- [ ] **Step 1: Write the seven decisions into the spec**, each in the section it changes, dated 14.12.2026.

- [ ] **Step 2: Write the failing test**

```ts
it('creates the tables, twice without an error, and runs the tagged sql', async () => {
  const db = await createTestDb();
  for (const statement of MARKETING_SCHEMA) await db.exec(statement);
  await db.sql`INSERT INTO wa_subscribers (phone, email, consent_text) VALUES (${'+972501234567'}, ${'a@b.test'}, ${'x'})`;
  expect(await db.sql`SELECT phone, source FROM wa_subscribers`).toEqual([{ phone: '+972501234567', source: 'popup' }]);
});
it('refuses a second open campaign for the same message in the same mode', async () => {
  // one wa_templates row, then two campaigns with status 'sending', dry_run false
  await expect(insertCampaign()).resolves.toBeDefined();
  await expect(insertCampaign()).rejects.toThrow(/campaigns_one_open/);
});
```

- [ ] **Step 3: Run it.** `npx vitest run src/test/pg.test.ts`. Expected: FAIL, modules not found.

- [ ] **Step 4: Write the schema exactly as below**, one statement per array item, then `createTestDb` and the script. The script has `create-whatsapp-tables.mjs`'s header comment and `DATABASE_URL` check, and runs each item with `sql.query(statement)`.

```sql
CREATE TABLE IF NOT EXISTS wa_subscribers (
  phone        text PRIMARY KEY,
  first_name   text NOT NULL DEFAULT '',
  email        text NOT NULL,
  source       text NOT NULL DEFAULT 'popup',
  consent_text text NOT NULL,
  consented_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wa_subscribers_email ON wa_subscribers (email);

CREATE TABLE IF NOT EXISTS wa_templates (
  id           bigserial PRIMARY KEY,
  name         text NOT NULL UNIQUE,
  title        text NOT NULL,
  body         text NOT NULL,
  uses_name    boolean NOT NULL,
  image_url    text,
  button_label text,
  button_url   text,
  status       text NOT NULL CHECK (status IN ('draft','pending','approved','rejected','unavailable')),
  status_note  text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS campaigns (
  id          bigserial PRIMARY KEY,
  template_id bigint NOT NULL REFERENCES wa_templates (id),
  status      text NOT NULL CHECK (status IN ('sending','paused','done')),
  dry_run     boolean NOT NULL,
  note        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_one_open
  ON campaigns (template_id, dry_run) WHERE status <> 'done';

CREATE TABLE IF NOT EXISTS campaign_recipients (
  campaign_id         bigint NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  phone               text NOT NULL,
  first_name          text NOT NULL DEFAULT '',
  status              text NOT NULL DEFAULT 'queued' CHECK (status IN
                        ('queued','sending','sent','dry_run','failed','unknown','skipped')),
  attempts            int NOT NULL DEFAULT 0,
  whatsapp_message_id text,
  error_code          int,
  last_error          text NOT NULL DEFAULT '',
  claimed_at          timestamptz,
  sent_at             timestamptz,
  PRIMARY KEY (campaign_id, phone)
);
CREATE INDEX IF NOT EXISTS campaign_recipients_queued ON campaign_recipients (campaign_id) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS campaign_recipients_claimed ON campaign_recipients (claimed_at);
CREATE INDEX IF NOT EXISTS campaign_recipients_phone ON campaign_recipients (phone);
CREATE INDEX IF NOT EXISTS campaign_recipients_wamid
  ON campaign_recipients (whatsapp_message_id) WHERE whatsapp_message_id IS NOT NULL;
```

Neon returns `bigint` as a string and PGlite as a number, so every id read from a row goes through `Number()`.

- [ ] **Step 5: Run the test and `node --check` on both scripts.** Expected: PASS, no output. Do not run the table script.
- [ ] **Step 6: Commit** `feat: add WhatsApp marketing tables and an in-memory Postgres for tests`

---

### Task 2: Phone field in the club popup

**Files:**
- Create: `src/lib/wa-marketing/subscribers.ts`, `src/lib/wa-marketing/types.ts`
- Modify: `src/lib/whatsapp/consent-text.ts`, `src/app/api/club/subscribe/route.ts`, `src/components/ClubPopup.tsx`, `src/app/privacy/page.tsx`
- Test: `src/lib/wa-marketing/subscribers.test.ts`, `src/app/api/club/subscribe/route.test.ts`, `src/components/ClubPopup.test.tsx`, `src/lib/whatsapp/consent-text.test.ts`

**Interfaces:**
- Consumes: `createTestDb`, `normalizeIsraeliMobile`, `maskPhone`, `describeError`.
- Produces: `saveSubscriber(input: { phone: string; firstName: string; email: string }): Promise<void>`; `POPUP_CONSENT_TEXT`, `POPUP_PHONE_HINT`, `POPUP_PHONE_ERROR` in `consent-text.ts`. The subscribe request gains `phone: string`.

Exact copy:

| Where | Text |
|-------|------|
| Email placeholder | `כתובת מייל` |
| Phone placeholder | `נייד לוואטסאפ (לא חובה)` |
| `POPUP_PHONE_HINT`, under the phone | `מבצעים וספרים חדשים ישירות לוואטסאפ. אפשר להסיר בכל עת.` |
| `POPUP_CONSENT_TEXT`, under the button | `ההצטרפות כוללת קבלת דיוור מ-KidCode במייל, וגם בוואטסאפ אם הוספתם מספר. אפשר להסיר בכל עת.` |
| `POPUP_PHONE_ERROR` | `זה לא נראה כמו מספר נייד. אפשר לתקן, או להשאיר ריק.` |
| Privacy page, new first paragraph under "הודעות וואטסאפ" | `אם הוספתם מספר נייד בהצטרפות למועדון, נשלח לכם בוואטסאפ הודעות על מבצעים וספרים חדשים, עד שתבקשו להפסיק. אנחנו שומרים את המספר, את נוסח ההסכמה ואת מועד ההצטרפות.` |

- [ ] **Step 1: Write the failing store tests** (real SQL)

```ts
const DANA = { phone: '+972501234567', firstName: 'דנה', email: 'dana@example.test' };

it('stores the number with the exact consent text and clears an earlier opt-out', async () => {
  await sql`INSERT INTO wa_opt_outs (phone, reason) VALUES (${DANA.phone}, ${'reply'})`;
  await saveSubscriber(DANA);
  expect(await sql`SELECT consent_text, source FROM wa_subscribers`).toEqual([{ consent_text: POPUP_CONSENT_TEXT, source: 'popup' }]);
  expect(await sql`SELECT * FROM wa_opt_outs`).toEqual([]);
});
it('joining again keeps one row, renews the consent time and keeps the old name when none is given', async () => {
  await saveSubscriber(DANA);
  await sql`UPDATE wa_subscribers SET consented_at = now() - interval '30 days'`;
  await saveSubscriber({ ...DANA, firstName: '' });
  const rows = await sql`SELECT first_name, consented_at > now() - interval '1 minute' AS fresh FROM wa_subscribers`;
  expect(rows).toEqual([{ first_name: 'דנה', fresh: true }]);
});
```

- [ ] **Step 2: Write the failing route tests** (mock `@/lib/db`, `send-welcome-email`, `rate-limit`, `subscribers`)

```ts
it.each(['050-123-4567', '+972 50 123 4567', '0501234567'])('accepts %s', async (phone) => {
  expect((await post({ email: 'a@b.test', phone })).status).toBe(200);
  expect(saveSubscriber).toHaveBeenCalledWith({ phone: '+972501234567', firstName: '', email: 'a@b.test' });
});
it.each(['03-1234567', '050123', 'abc'])('refuses %s before writing anything', async (phone) => {
  const res = await post({ email: 'a@b.test', phone });
  expect(res.status).toBe(400);
  expect((await res.json()).message).toBe(POPUP_PHONE_ERROR);
  expect(statements).toEqual([]);
});
it.each([undefined, '', '   '])('joins without a phone (%s)', async (phone) => { /* 200, saveSubscriber not called */ });
it('still joins and returns the same answer when saving the phone fails', async () => {
  saveSubscriber.mockRejectedValueOnce(new Error('insert +972501234567 failed'));
  const res = await post({ email: 'a@b.test', phone: '0501234567' });
  expect(res.status).toBe(200);
  expect(errorLog()).not.toContain('972501234567');
});
it('a filled honeypot saves no phone', async () => { /* website: 'x' gives 200 and no writes */ });
```

- [ ] **Step 3: Write the failing popup tests** (`// @vitest-environment jsdom`; mock `next/navigation`, `@/lib/consent`, `@/lib/pixel`, `@/lib/cart-sync`; fake timers past `POPUP_DELAY_MS`)

```ts
it.each(['coupon', 'sale'])('shows the optional phone and the new consent line in the %s version', async (kind) => {
  await openPopup(kind); // mocks clubPopupOffer
  expect((screen.getByPlaceholderText('נייד לוואטסאפ (לא חובה)') as HTMLInputElement).required).toBe(false);
  expect((screen.getByPlaceholderText('כתובת מייל') as HTMLInputElement).required).toBe(true);
  expect(screen.getByText(POPUP_CONSENT_TEXT)).toBeTruthy();
});
it('a bad phone shows the error, sends nothing and keeps what was typed', async () => {
  // type an email and '03-1234567', submit
  expect(screen.getByRole('alert').textContent).toBe(POPUP_PHONE_ERROR);
  expect(fetch).not.toHaveBeenCalled();
  expect(phoneInput().value).toBe('03-1234567');
});
it('typed email and phone read left to right, empty fields read right to left', async () => {
  expect(phoneInput().dir).toBe('rtl'); type(phoneInput(), '050'); expect(phoneInput().dir).toBe('ltr');
});
```

- [ ] **Step 4: Run them.** `npx vitest run src/lib/wa-marketing src/app/api/club src/components/ClubPopup.test.tsx`. Expected: FAIL.

- [ ] **Step 5: Implement.**
  - `saveSubscriber`: one statement, `WITH cleared AS (DELETE FROM wa_opt_outs WHERE phone = ...) INSERT INTO wa_subscribers ... ON CONFLICT (phone) DO UPDATE`.
  - Route: check the phone next to the email check, before the rate limit and any write. Save it right after the `club_members` upsert, inside its own `try`, logging `maskPhone` and `describeError`. The response does not change.
  - Popup: the phone input goes under the email (`type="tel"`, `inputMode="tel"`, `autoComplete="tel"`, `maxLength={20}`), both with `text-right` and `dir` set to `ltr` only while they hold text. Check with `normalizeIsraeliMobile` before the request. The error line gets `role="alert"`.

- [ ] **Step 6: Run them again, then the full suite.** Expected: PASS.
- [ ] **Step 7: Check the popup in the preview** at 320 and 1440 wide, in both versions: nothing overflows and the button stays reachable at 320x568.
- [ ] **Step 8: Commit** `feat: collect WhatsApp numbers in the club popup`

---

### Task 3: One refusal covers both channels, for list members too

**Files:**
- Modify: `src/lib/club-unsubscribe.ts`, `src/lib/whatsapp/opt-out-store.ts` (`emailsForPhone`), `src/lib/whatsapp/inbound.ts` (only the comment that says there is no way to join again)
- Test: `src/lib/club-unsubscribe.test.ts` (update the expected statements), `src/lib/wa-marketing/one-refusal.test.ts` (real SQL)

**Interfaces:** no signature changes.

- [ ] **Step 1: Write the failing tests**

```ts
it('an email unsubscribe opts out the number that joined with that email', async () => {
  await saveSubscriber(DANA);
  await unsubscribeEmailFromClub('Dana@Example.test');
  expect(await sql`SELECT phone, reason FROM wa_opt_outs`).toEqual([{ phone: DANA.phone, reason: 'email-unsubscribe' }]);
});
it('a number known from both a cart and the popup is opted out once, and its reminder stops', async () => { /* one row; the sequence is 'opted_out' */ });
it('a WhatsApp opt-out finds the email from the popup', async () => {
  await saveSubscriber(DANA);
  expect(await postgresInboundDeps(config, client).emailsForPhone(DANA.phone)).toEqual(['dana@example.test']);
});
it('leaves other members alone', async () => { /* a second subscriber has no opt-out row */ });
```

- [ ] **Step 2: Run.** Expected: FAIL, empty results.
- [ ] **Step 3: Implement**: each lookup reads `wa_cart_sequences` `UNION` `wa_subscribers`.
- [ ] **Step 4: Run these and the full suite.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: honour one refusal across email and the WhatsApp list`

---

### Task 4: Admin tabs, WhatsApp list page and connection status

The connection strip is the first real use of the hub key: it fetches the token and reads the number's state from Meta, and sends nothing.

**Files:**
- Create: `src/lib/whatsapp/graph.ts`, `src/lib/whatsapp/account-status.ts`, `src/app/api/admin/whatsapp/{subscribers,connection}/route.ts`, `src/app/admin/whatsapp/subscribers/page.tsx`, `src/components/admin/whatsapp/{WhatsappNav,ConnectionStrip}.tsx`
- Modify: `src/lib/whatsapp/client.ts` (its private token and fetch code moves to `graph.ts`), `src/lib/wa-marketing/subscribers.ts`, `src/app/admin/whatsapp/page.tsx` (tabs and strip)
- Test: `graph.test.ts`, `account-status.test.ts`, the two `route.test.ts`, `subscribers/page.test.tsx`, `ConnectionStrip.test.tsx`

**Interfaces:**
- Produces:

```ts
// graph.ts. WhatsAppSendError moves here and client.ts re-exports it.
export interface GraphRequest {
  /** Names the call in error messages: "WhatsApp <action> failed (code): detail". */
  action: string;
  method: 'GET' | 'POST';
  path: string; // '/<id>/messages'
  query?: Record<string, string>;
  json?: unknown;
  bytes?: Uint8Array;
  headers?: Record<string, string>;
  timeoutMs?: number; // default 15_000
}
export class GraphClient {
  constructor(options: { accessToken: AccessTokenProvider; fetchImpl?: typeof fetch });
  request<T>(request: GraphRequest): Promise<T>; // throws WhatsAppSendError; code 190 invalidates the token
}
export class WhatsAppSendError extends Error {
  constructor(message: string, code: number | null, userMessage?: string | null); // userMessage: Meta's error_user_msg
  readonly code: number | null;
  readonly userMessage: string | null;
}

// account-status.ts
export interface AccountStatus { displayPhoneNumber: string; status: string; qualityRating: string; dailyLimit: number | null }
export function parseMessagingLimit(tier: string | undefined): number | null;
export function fetchAccountStatus(graph: GraphClient, phoneNumberId: string): Promise<AccountStatus>;

// types.ts
export interface SubscriberRow { phone: string; firstName: string; email: string; consentedAt: string; optedOut: boolean }
export type ConnectionPayload =
  | { state: 'not-configured' }
  | { state: 'error'; dryRun: boolean; reason: string }
  | { state: 'connected'; dryRun: boolean; account: AccountStatus };

// subscribers.ts
export function listSubscribers(): Promise<SubscriberRow[]>; // newest consent first, at most 1,000
```

- [ ] **Step 1: Write the failing tests**

```ts
expect(parseMessagingLimit('TIER_250')).toBe(250);
expect(parseMessagingLimit('TIER_10K')).toBe(10_000);
expect(parseMessagingLimit('TIER_UNLIMITED')).toBeNull();
expect(parseMessagingLimit(undefined)).toBeNull();

it('sends the token in the header and never in the address', async () => {
  await fetchAccountStatus(graph, '123');
  const [url, init] = fetchImpl.mock.calls[0];
  expect(url).toBe('https://graph.facebook.com/v23.0/123?fields=display_phone_number%2Cstatus%2Cquality_rating%2Cwhatsapp_business_manager_messaging_limit');
  expect(init.headers.Authorization).toBe('Bearer wa-token');
});
// Connection route: 401 without admin; 'not-configured' without env; 'error' with reason
// 'hub token request failed with status 404' when the hub refuses, HTTP 200, and no key or token in the body.
// Subscribers route: 401 without admin; an opted-out member comes back with optedOut: true.
// List page: phones and emails have dir="ltr"; empty state "עוד אין נרשמים לוואטסאפ"; the count leaves out opted-out members.
// Strip: 'connected' and dryRun shows both "המספר מחובר" and "מצב ניסיון: לא נשלחות הודעות ללקוחות".
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `client.test.ts` must pass without edits: that is the proof the move changed nothing. The connection route uses `loadWebhookConfig()`, so it needs no new settings. Tabs, with `aria-current="page"` on the open one: `תזכורות` (`/admin/whatsapp`), `רשימת תפוצה` (`/subscribers`), `הודעות` (`/messages`), `קמפיינים` (`/campaigns`). The last two are added in Tasks 8 and 12, with their pages. The admin header keeps its one "וואטסאפ" link.

Strip copy, connected: `המספר מחובר. Meta מאפשרת עד 250 אנשים ביממה.` (drop the second sentence when the limit is null). Error: `אין חיבור ל-WhatsApp:` and the reason.

- [ ] **Step 4: Run these and the full suite.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the WhatsApp list page and connection status to the admin`

---

### Task 5: Release 1 goes live (human steps)

- [ ] **Step 1:** Full suite, `npx tsc --noEmit`, `npm run lint`, `npm run build`. All clean. Open the PR.
- [ ] **Step 2:** The client approves the popup and privacy wording.
- [ ] **Step 3:** Run the table script **before** merging, because the email unsubscribe link now reads `wa_subscribers`:
  `node --env-file=.env.local scripts/create-whatsapp-marketing-tables.mjs`, on this branch, with the production `DATABASE_URL` in that file. Expected: its "ready" line. It only adds tables, and covers release 2 as well.
- [ ] **Step 4:** Merge, which deploys. Open `/admin/whatsapp`. Expected: "המספר מחובר" and the daily limit, which proves the hub key. Write the limit down for `CAMPAIGN_DAILY_CAP`. If it shows an error instead, fix that before the cart reminders leave dry run, since they use the same key.
- [ ] **Step 5:** The developer joins from the popup with their own phone, sees it in the list, uses the email unsubscribe link, sees the phone on the removal list, joins again and sees it cleared.

---

# Release 2: messages and campaigns

### Task 6: Message rules

**Files:**
- Create: `src/lib/wa-marketing/compose.ts`
- Test: `src/lib/wa-marketing/compose.test.ts`

**Interfaces:**
- Produces:

```ts
export const NAME_TOKEN = '«שם פרטי»';
export const EXAMPLE_NAME = 'דנה';
export const LIMITS = { title: 60, body: 1024, buttonLabel: 25, buttonUrl: 2000 } as const;
export interface MessageDraft { title: string; body: string; buttonLabel: string; buttonUrl: string }
export interface DraftProblem { field: 'title' | 'body' | 'button' | 'image'; text: string }
/** existingBodies are toMetaBody() texts of messages already sent to Meta. */
export function checkDraft(draft: MessageDraft, existingBodies: string[]): DraftProblem[];
export function usesName(body: string): boolean;
export function toMetaBody(body: string): string;      // trims, 3+ newlines become 2, the token becomes {{1}}
export function toPreviewBody(body: string): string;   // the token becomes EXAMPLE_NAME
export function metaTemplateName(now: Date, random?: () => string): string; // wa_20261220_k3x9ab, Israel date
```

- [ ] **Step 1: Write the failing test**, one case per row, asserting the whole problem list:

| Draft | Problem text |
|-------|--------------|
| empty title | `צריך שם להודעה. הוא מופיע רק כאן, לא ללקוחות.` |
| title of 61 | `השם ארוך מדי: עד 60 תווים.` |
| empty body | `צריך לכתוב את ההודעה.` |
| 1,025 characters after `toMetaBody` | `ההודעה ארוכה מדי: עד 1,024 תווים.` |
| token first or last, also with spaces around it | `השם הפרטי לא יכול לפתוח או לסגור את ההודעה. אפשר להוסיף לפניו "היי".` |
| token twice | `אפשר להוסיף את השם הפרטי פעם אחת.` |
| `{{` or `}}` in the body or the link | `אי אפשר להשתמש בסימנים {{ }}.` |
| same `toMetaBody` as an existing message | `כבר יש הודעה עם הטקסט הזה. Meta דורשת טקסט שונה בכל הודעה.` |
| label without a link, or a link without a label | `לכפתור צריך גם כיתוב וגם קישור.` |
| label of 26 | `הכיתוב על הכפתור ארוך מדי: עד 25 תווים.` |
| `http://`, `javascript:`, or not a URL | `הקישור צריך להתחיל ב-https://` |
| link of 2,001 | `הקישור ארוך מדי: עד 2,000 תווים.` |

Plus: a good draft gives `[]`, with and without a button; `toMetaBody('היי «שם פרטי», שלום')` is `'היי {{1}}, שלום'`; the name matches `/^wa_\d{8}_[a-z0-9]{6}$/`.

- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the WhatsApp message rules`

---

### Task 7: Send a message to Meta for approval

**Files:**
- Create: `src/lib/whatsapp/template-api.ts`, `src/lib/wa-marketing/{messages,submit,images}.ts`, `src/app/api/admin/whatsapp/messages/route.ts`
- Modify: `src/lib/whatsapp/config.ts`, `src/lib/wa-marketing/types.ts`, `package.json` (`npm i @vercel/blob`)
- Test: one test file beside each; `messages.test.ts` uses real SQL

**Interfaces:**
- Consumes: `GraphClient`, `compose.ts`, `OPT_OUT_BUTTON_LABEL`, `createTestDb`.
- Produces:

```ts
// config.ts. Built on loadWebhookConfig, so campaigns never run where opt-outs cannot arrive.
export interface MarketingConfig extends WebhookConfig {
  wabaId: string;          // WHATSAPP_WABA_ID
  appId: string | null;    // WHATSAPP_APP_ID; null turns images off
  sendsPerMinute: number;  // default 30; a value that is not a positive integer gives the default
  dailyCap: number;        // default 200, same rule
}
export function loadMarketingConfig(env?: Env): MarketingConfig | null;

// template-api.ts
export interface MetaTemplate { name: string; language: string; status: string; rejectedReason: string | null }
export interface NewTemplate {
  name: string; metaBody: string; usesName: boolean;
  button: { label: string; url: string } | null; headerHandle: string | null;
}
export interface MessageImage { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' }
export class TemplateApi {
  constructor(options: { graph: GraphClient; wabaId: string; appId: string | null });
  list(): Promise<MetaTemplate[]>;                    // follows paging.cursors.after while paging.next exists, at most 10 pages
  create(input: NewTemplate): Promise<{ status: string }>;
  uploadImage(image: MessageImage): Promise<string>;  // the header handle
}

// images.ts
export const MAX_IMAGE_BYTES = 4_000_000;
export function readImage(bytes: Uint8Array): MessageImage | null; // by magic bytes, not by file name
export function imagesEnabled(appId: string | null, env?: Env): boolean; // appId, and BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID
export function storeImage(image: MessageImage, name: string): Promise<string>; // public Blob URL

// types.ts
export type MessageStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'unavailable';
export interface MarketingMessage {
  id: number; name: string; title: string; body: string; imageUrl: string | null;
  button: { label: string; url: string } | null; status: MessageStatus; statusNote: string; createdAt: string;
}
export interface MessagesPayload { messages: MarketingMessage[]; refreshed: boolean; imagesEnabled: boolean }

// messages.ts
export function listMessages(): Promise<MarketingMessage[]>; // newest first
export function insertDraft(input: { name: string; draft: MessageDraft; imageUrl: string | null }): Promise<number>;
export function setMessageStatus(id: number, status: MessageStatus, note: string): Promise<void>;
export function deleteDraft(id: number): Promise<void>; // only while status = 'draft'
export function syncMessages(api: Pick<TemplateApi, 'list'>): Promise<void>;

// submit.ts
export type SubmitResult =
  | { ok: true; id: number }
  | { ok: false; problems: DraftProblem[] }
  | { ok: false; metaError: string };
export function submitMessage(
  input: { draft: MessageDraft; image: MessageImage | null; replacesId: number | null },
  deps: { api: TemplateApi; storeImage: typeof storeImage; now: () => Date },
): Promise<SubmitResult>;
```

- [ ] **Step 1: Write the failing API tests.** The create payload, exactly:

```ts
expect(sentJson()).toEqual({
  name: 'wa_20261220_k3x9ab', language: 'he', category: 'MARKETING', parameter_format: 'positional',
  components: [
    { type: 'HEADER', format: 'IMAGE', example: { header_handle: ['4::aW'] } },
    { type: 'BODY', text: 'היי {{1}}, יש ספר חדש', example: { body_text: [['דנה']] } },
    { type: 'BUTTONS', buttons: [
      { type: 'URL', text: 'לספר', url: 'https://www.kidcode.org.il/' },
      { type: 'QUICK_REPLY', text: 'הסרה מרשימה' },
    ] },
  ],
});
// Without a name there is no "example"; without an image no HEADER; the quick reply is always there.
// Upload: POST /<APP_ID>/uploads with file_name, file_length and file_type in the query and Bearer auth,
// then POST /<id from the answer> with "Authorization: OAuth <token>", "file_offset: 0" and the bytes;
// returns "h". No request address contains the token.
```

- [ ] **Step 2: Write the failing store and submit tests**

```ts
it('maps Meta statuses and matches Hebrew templates by name', async () => {
  // APPROVED -> approved, PENDING and IN_APPEAL -> pending, REJECTED -> rejected with the reason,
  // PAUSED, DISABLED and anything new -> unavailable with Meta's word as the note
});
it('a sent message Meta no longer lists becomes unavailable; a draft stays a draft', async () => {});
it('never imports templates written elsewhere', async () => {
  await syncMessages({ list: async () => [{ name: 'kidcode_cart_reminder', language: 'he', status: 'APPROVED', rejectedReason: null }] });
  expect(await listMessages()).toEqual([]);
});
it('a draft whose creation timed out turns pending when Meta turns out to have it', async () => {});
it('stores the draft before calling Meta, and keeps it with the reason when Meta refuses', async () => {
  api.create.mockRejectedValue(new WhatsAppSendError('x', 100, 'הטקסט מפר את המדיניות'));
  expect(await submitMessage(input, deps)).toEqual({ ok: false, metaError: 'הטקסט מפר את המדיניות' });
  expect((await listMessages())[0]).toMatchObject({ status: 'draft', statusNote: 'הטקסט מפר את המדיניות' });
});
it('sending a fixed draft again removes the old draft row', async () => {});
it('a draft with a problem stores nothing and calls nobody', async () => {});
```

- [ ] **Step 3: Write the failing route tests.** GET: 401 without admin; 200 with `refreshed: false` and the stored list when Meta or the hub is down. POST (multipart: `title`, `body`, `buttonLabel`, `buttonUrl`, `replacesId`, `image`): 401; 503 without config; 400 with problems; a GIF renamed `.jpg` gives `התמונה צריכה להיות JPG או PNG.`; over the limit gives `התמונה גדולה מדי: עד 4MB.`; a Meta refusal gives 502 with `metaError`; success gives 201. Works the same in dry run.

- [ ] **Step 4: Run.** Expected: FAIL.

- [ ] **Step 5: Implement.** Submit runs in this order: sync (ignore a failure), check against the bodies of every non-draft message, store the image, insert the draft, upload the image to Meta, create, set the status from Meta's answer, delete `replacesId`. An error without a Meta code leaves the note `לא ברור אם ההודעה הגיעה ל-Meta. רעננו את הדף בעוד כמה דקות.` Meta's own text goes through `redact()`; without one, use `Meta לא קיבלה את ההודעה (קוד N).` `setMessageStatus` and the sync are plain updates by id and name. The route sets `maxDuration = 60`; uploads use a 30-second timeout.

- [ ] **Step 6: Run these and the full suite.** Expected: PASS.
- [ ] **Step 7: Commit** `feat: send marketing messages to Meta for approval`

---

### Task 8: Messages page and editor

**Files:**
- Create: `src/app/admin/whatsapp/messages/page.tsx`, `src/app/admin/whatsapp/messages/new/page.tsx`, `src/components/admin/whatsapp/MessagePreview.tsx`
- Modify: `WhatsappNav.tsx` (the `הודעות` tab)
- Test: a `page.test.tsx` beside each page

**Interfaces:**
- Consumes: the messages API, `checkDraft`, `toPreviewBody`, `usesName`, `NAME_TOKEN`, `LIMITS`.
- Produces: `MessagePreview(props: { body: string; imageUrl: string | null; buttonLabel: string })`. Task 12 reuses it.

List: each card shows the title, a status pill, the preview text, the note, and `שכפול לעריכה`, which opens `/admin/whatsapp/messages/new?from=<id>`. Pills: draft `לא נשלחה לאישור`, pending `בבדיקה של Meta`, approved `מאושרת`, rejected `נדחתה`, unavailable `לא זמינה`. When `refreshed` is false: `לא הצלחנו לרענן מול Meta. אלה הסטטוסים האחרונים ששמורים אצלנו.` Empty: `עוד אין הודעות. כותבים אחת ושולחים לאישור של Meta.`

Editor: title, image (hidden unless `imagesEnabled`), body with the chip `הוסף שם פרטי`, button label and link, and a fixed line `כפתור "הסרה מרשימה" מצורף לכל הודעה.` The preview sits beside the form from 1024 wide, and under it below that.

- [ ] **Step 1: Write the failing tests**

```ts
it('puts the name where the cursor is and shows an example in the preview', async () => {
  type(body(), 'היי , יש ספר חדש'); body().setSelectionRange(4, 4);
  click('הוסף שם פרטי');
  expect(body().value).toBe('היי «שם פרטי», יש ספר חדש');
  expect(preview().textContent).toContain('היי דנה, יש ספר חדש');
  expect(button('הוסף שם פרטי').disabled).toBe(true); // once per message
});
it('shows a problem only for a field that was touched, or after pressing send', async () => {});
it('sends once on a double click, and returns to the list on success', async () => {});
it('keeps everything typed and shows the reason when Meta refuses', async () => {});
it('a copy brings back the text and button, and asks for the image again', async () => {
  expect(screen.getByText('צריך לבחור את התמונה שוב.')).toBeTruthy();
});
it('body text is shown as text, never as HTML', async () => {
  type(body(), '<img src=x onerror=alert(1)>');
  expect(preview().querySelector('img')).toBeNull();
});
```

- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Check both pages in the preview** with the API mocked, at 375 and 1440 wide: right to left, no overflow, the form works with the keyboard only.
- [ ] **Step 6: Commit** `feat: add the WhatsApp message editor`

---

### Task 9: What the sender needs: image header, shared name, failure kinds

**Files:**
- Create: `src/lib/whatsapp/first-name.ts`, `src/lib/wa-marketing/failures.ts`
- Modify: `src/lib/whatsapp/client.ts`, `src/lib/cart-sequence/run.ts` (import the moved function)
- Test: `first-name.test.ts`, `failures.test.ts`, `client.test.ts` (one new case)

**Interfaces:**
- Produces: `firstNameParameter(firstName: string): string`, moved unchanged with its pattern and the fallback `לקוח/ה`; `TemplateSendInput.headerImageUrl?: string`; and

```ts
export type FailureKind = 'recipient' | 'opted-out' | 'retry-later' | 'account' | 'unknown';
export function failureKindOfCode(code: number): Exclude<FailureKind, 'unknown'>;
export function failureKind(error: unknown): FailureKind; // no Meta code means 'unknown'
export function pauseNote(code: number): string;
```

| Kind | Meta codes | Effect |
|------|-----------|--------|
| `recipient` | 130403, 130472, 131021, 131026, 131049, 131066 | this person failed, carry on |
| `opted-out` | 131050 | this person failed and joins the do-not-message list, carry on |
| `retry-later` | 1, 2, 4, 190, 80007, 130429, 131000, 131016, 131056, 131057, 133004 | back to the queue, end this minute |
| `account` | every other code | back to the queue, pause the campaign |
| `unknown` | no code (timeout, network) | never resent, end this minute |

An unlisted code pauses on purpose: one person is affected, not the whole list.

- [ ] **Step 1: Write the failing tests**: every row of the table, 131042 and the made-up 999999 as `account`; `pauseNote(131042)` is `Meta לא קיבלה את התשלום: צריך אמצעי תשלום תקין בחשבון הוואטסאפ.` and `pauseNote(999999)` is `Meta עצרה את השליחה (קוד 999999).`; a send with `headerImageUrl` puts `{ type: 'header', parameters: [{ type: 'image', image: { link } }] }` first in `components`; names: `'דנה'` stays, `''`, `'http://x'` and 21 letters give `לקוח/ה`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run with the full suite** (the reminder tests must pass without edits). Expected: PASS.
- [ ] **Step 5: Commit** `refactor: share the name parameter and classify WhatsApp send failures`

---

### Task 10: Campaign store

**Files:**
- Create: `src/lib/wa-marketing/campaigns.ts`
- Modify: `src/lib/wa-marketing/types.ts`
- Test: `src/lib/wa-marketing/campaigns.test.ts` (all real SQL)

**Interfaces:**
- Produces:

```ts
// types.ts
export type CampaignStatus = 'sending' | 'paused' | 'done';
export interface CampaignRow {
  id: number; messageId: number; title: string; status: CampaignStatus; dryRun: boolean; note: string; createdAt: string;
  counts: { waiting: number; sent: number; trial: number; failed: number; unknown: number; skipped: number };
}

// campaigns.ts
export interface Recipient { campaignId: number; phone: string }
export interface ClaimedRecipient extends Recipient {
  firstName: string; templateName: string; usesName: boolean; imageUrl: string | null; attempts: number;
}
export const MAX_ATTEMPTS = 3;
export function countAudience(messageId: number): Promise<number>;
export function createCampaign(input: { messageId: number; confirmedCount: number; dryRun: boolean }): Promise<number | null>;
export function claimNext(dryRun: boolean): Promise<ClaimedRecipient | null>;
export function markSent(r: Recipient, messageId: string): Promise<void>;
export function markTrial(r: Recipient): Promise<void>;        // status 'dry_run'
export function markFailed(r: Recipient, note: string, code: number | null): Promise<void>;
export function markUnknown(r: Recipient, note: string): Promise<void>;
export function requeue(r: Recipient, note: string, code: number): Promise<void>; // 'failed' once attempts reach MAX_ATTEMPTS
export function expireStuck(): Promise<number>;                // 'sending' for over 10 minutes becomes 'unknown'
export function skipOptedOut(): Promise<number>;               // queued and on wa_opt_outs becomes 'skipped'
export function usedInLastDay(dryRun: boolean): Promise<number>; // claimed_at in 24 h, status sending, sent, dry_run or unknown
export function finishDrained(dryRun: boolean): Promise<void>;
export function pauseCampaign(id: number, note: string): Promise<boolean>;
export function resumeCampaign(id: number): Promise<boolean>;
export function listCampaigns(): Promise<CampaignRow[]>;       // newest first, at most 50
```

- [ ] **Step 1: Write the failing tests**

```ts
it('queues everyone on the list except opted-out numbers', async () => {});
it('creates nothing when the confirmed count is off by one, is zero, or the message is not approved', async () => {});
it('a second identical request creates nothing', async () => {
  expect(await createCampaign({ messageId, confirmedCount: 2, dryRun: false })).toEqual(expect.any(Number));
  expect(await createCampaign({ messageId, confirmedCount: 2, dryRun: false })).toBeNull();
});
it('a later campaign of the same message reaches only new people and people whose copy failed', async () => {
  // sent, unknown and queued are left out; failed and skipped-then-rejoined come back
});
it('a trial campaign does not count as having received the message', async () => {});
it('never hands out a number that opted out after the campaign started', async () => {});
it('never hands out the same person twice', async () => {});
it('a trial campaign is claimed only in dry run, a real one only outside it', async () => {
  await createCampaign({ messageId, confirmedCount: 2, dryRun: true });
  expect(await claimNext(false)).toBeNull();
  expect(await claimNext(true)).not.toBeNull();
});
it('hands out nothing from a paused campaign, and continues after resume', async () => {});
it('a person stuck in sending for 11 minutes becomes unknown and is never claimed again', async () => {});
it('requeue goes to the back of the queue, and the third attempt fails instead', async () => {});
it('finishes a campaign only when nobody is queued or sending', async () => {});
```

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement.** These two statements were run on PGlite against Task 1's schema while planning. Use them as they are; the other functions are plain updates.

```sql
-- createCampaign. countAudience is the same audience query under SELECT count(*).
WITH audience AS (
  SELECT s.phone, s.first_name FROM wa_subscribers s
  WHERE NOT EXISTS (SELECT 1 FROM wa_opt_outs o WHERE o.phone = s.phone)
    AND NOT EXISTS (
      SELECT 1 FROM campaign_recipients r JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.phone = s.phone AND c.template_id = ${messageId} AND NOT c.dry_run
        AND r.status IN ('queued','sending','sent','unknown'))
), created AS (
  INSERT INTO campaigns (template_id, status, dry_run)
  SELECT t.id, 'sending', ${dryRun}::boolean FROM wa_templates t
  WHERE t.id = ${messageId} AND t.status = 'approved'
    AND (SELECT count(*) FROM audience) = ${confirmedCount}::int AND ${confirmedCount}::int > 0
  ON CONFLICT DO NOTHING RETURNING id
)
INSERT INTO campaign_recipients (campaign_id, phone, first_name)
SELECT created.id, audience.phone, audience.first_name FROM created CROSS JOIN audience
RETURNING campaign_id;

-- claimNext
UPDATE campaign_recipients r
SET status = 'sending', attempts = r.attempts + 1, claimed_at = now()
FROM (
  SELECT q.campaign_id, q.phone FROM campaign_recipients q JOIN campaigns c ON c.id = q.campaign_id
  WHERE q.status = 'queued' AND c.status = 'sending' AND c.dry_run = ${dryRun}
    AND NOT EXISTS (SELECT 1 FROM wa_opt_outs o WHERE o.phone = q.phone)
  ORDER BY c.created_at, q.attempts, q.phone
  LIMIT 1 FOR UPDATE OF q SKIP LOCKED
) n
JOIN campaigns own ON own.id = n.campaign_id
JOIN wa_templates t ON t.id = own.template_id
WHERE r.campaign_id = n.campaign_id AND r.phone = n.phone
RETURNING r.campaign_id, r.phone, r.first_name, r.attempts, t.name, t.uses_name, t.image_url;
```

- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the WhatsApp campaign store`

---

### Task 11: The send loop and its cron

**Files:**
- Create: `src/lib/wa-marketing/drain.ts`, `src/app/api/cron/wa-drain-campaigns/route.ts`
- Modify: `vercel.json` (`{ "path": "/api/cron/wa-drain-campaigns", "schedule": "* * * * *" }`), `src/lib/whatsapp/opt-out-store.ts`, `src/app/admin/whatsapp/page.tsx` (reason label `'whatsapp-settings': 'חסימת דיוור בוואטסאפ'`)
- Test: `drain.test.ts` (a fake store), `route.test.ts`

**Interfaces:**
- Consumes: Task 10's functions as `CampaignStore = typeof import('./campaigns')`, narrowed with `Pick` to what the loop calls; `failureKind`, `pauseNote`, `firstNameParameter`, `isWhatsAppQuietHours`.
- Produces: `recordWhatsappBlock(phone: string): Promise<void>` in `opt-out-store.ts` (inserts reason `whatsapp-settings`, does nothing on conflict), and

```ts
export interface DrainSummary {
  held: 'quiet' | 'cap' | null;
  stopped: 'retry-later' | 'account' | 'unknown' | 'quiet' | 'time' | null;
  sent: number; trial: number; failed: number; unknown: number;
}
export interface DrainDeps {
  store: CampaignStore; whatsapp: Pick<WhatsAppClient, 'sendTemplate'>; recordBlock(phone: string): Promise<void>;
  dryRun: boolean; sendsPerMinute: number; dailyCap: number;
  now?: () => Date; clock?: () => number; budgetMs?: number; // default 40_000
  logger?: Pick<Console, 'info' | 'warn' | 'error'>;
}
export function drainCampaigns(deps: DrainDeps): Promise<DrainSummary>;
/** One mapping for campaigns and for Task 13's test send. */
export function templateSendInput(
  r: Pick<ClaimedRecipient, 'phone' | 'firstName' | 'templateName' | 'usesName' | 'imageUrl'>,
): TemplateSendInput;
```

- [ ] **Step 1: Write the failing loop tests**

```ts
it('in quiet hours claims nothing', async () => { /* Friday 17:00 and Tuesday 22:00 Israel time: held 'quiet' */ });
it('stops claiming when quiet hours begin in the middle of a run', async () => {});
it('sends at most sendsPerMinute, and never past the daily cap', async () => {
  // rate 30, cap 200, 190 used: exactly 10 sends. 200 used: held 'cap', no claim.
});
it('missing payment method: one attempt, campaign paused with the reason, the person back in the queue', async () => {
  sendTemplate.mockRejectedValue(new WhatsAppSendError('x', 131042));
  const summary = await drainCampaigns(deps);
  expect(sendTemplate).toHaveBeenCalledTimes(1);
  expect(store.requeue).toHaveBeenCalledTimes(1);
  expect(store.pauseCampaign).toHaveBeenCalledWith(1, pauseNote(131042));
  expect(summary.stopped).toBe('account');
  expect(summary.failed).toBe(0);
});
it('a timeout marks the person unknown, ends the run and is not put back in the queue', async () => {});
it('a person Meta cannot reach is marked failed and the next one is sent', async () => {});
it('131050 adds the number to the do-not-message list', async () => {});
it('a message that was sent but could not be recorded is not sent again', async () => {
  store.markSent.mockRejectedValueOnce(new Error('db')); // requeue and markFailed are not called
});
it('dry run calls Meta for nobody and marks everyone as a trial', async () => {});
it('no log line contains a full phone number', async () => {});
```

- [ ] **Step 2: Write the failing route tests**: 401 without the cron secret; `{ skipped: 'not-configured' }` without `WHATSAPP_WABA_ID`; 503 before any claim when the hub gives no token outside dry run; in dry run the hub is not called.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement.** Order in a run: quiet check; `expireStuck` and `skipOptedOut`; allowance = min(rate, cap − used); per person: time budget, quiet check, claim, send, record; then `finishDrained`, always, also after a stop. In `templateSendInput` the language is `he`, and `bodyParameters` is `[firstNameParameter(firstName)]` only when `usesName`. The route copies `wa-cart-sequences/route.ts`.
- [ ] **Step 5: Run these and the full suite.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: send WhatsApp campaigns at a steady pace`

---

### Task 12: Campaigns page

**Files:**
- Create: `src/app/api/admin/whatsapp/campaigns/route.ts` (GET, POST), `.../campaigns/audience/route.ts` (GET), `.../campaigns/[id]/route.ts` (PATCH), `src/app/admin/whatsapp/campaigns/page.tsx`, `src/components/admin/whatsapp/SendConfirm.tsx`
- Modify: `WhatsappNav.tsx` (the `קמפיינים` tab), the messages page (`שליחה לרשימה` on approved messages, to `/admin/whatsapp/campaigns?message=<id>`)
- Test: one test file beside each route and component

**Interfaces:**
- Consumes: Task 10 and 11, `syncMessages`, `MessagePreview`.
- Produces: `GET campaigns` gives `{ campaigns: CampaignRow[]; dryRun: boolean; dailyCap: number }`; `GET audience?messageId=` gives `{ count: number }`; `POST campaigns` takes `{ messageId: number; confirmedCount: number }` and gives 201 `{ id }`; `PATCH campaigns/[id]` takes `{ action: 'pause' | 'resume' }`.

`SendConfirm` copy, with the count in place of 120: `ההודעה תישלח ל-120 אנשים. לאישור מקלידים 120.` (for one person: `ההודעה תישלח לאדם אחד. לאישור מקלידים 1.`) Above the cap, add `נשלחות עד 200 הודעות ביממה, אז זה ייקח כ-N ימים.` In dry run, add `מצב ניסיון: ההודעה לא תישלח ללקוחות.` With a count of zero, in place of the input: `כל מי שברשימה כבר קיבל את ההודעה הזאת, או שהרשימה ריקה.`

Counts on each campaign card: `ממתינים`, `נשלחו` (or `ניסיון`), `נכשלו`, `לא ידוע`, `הוסרו לפני השליחה`. A paused campaign shows its note and `המשך`; a sending one shows `עצירה`. During quiet hours a sending campaign says `השליחה תמשיך אחרי שעות השקט.`

- [ ] **Step 1: Write the failing tests**

```ts
// POST: 401; 400 for a count that is not a positive integer; refreshes the statuses from Meta first and
// answers 502 when that fails outside dry run; 409 with the new count when createCampaign gives null;
// the campaign's dryRun comes from the server's config, never from the request.
it('the send button works only when the typed number equals the count', async () => {
  type(input(), '12'); expect(send().disabled).toBe(true);
  type(input(), '120'); expect(send().disabled).toBe(false);
});
it('a changed count shows the new number and asks to type it again', async () => {
  expect(screen.getByText('הרשימה השתנתה בינתיים. עכשיו יש בה 121 אנשים.')).toBeTruthy();
  expect(input().value).toBe('');
});
it('refreshes every 15 seconds while a campaign is sending, and stops when none is', async () => {});
it('pause and resume answer 409 when the campaign is already done', async () => {});
```

- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run with the full suite.** Expected: PASS.
- [ ] **Step 5: Check the page in the preview** with the API mocked, at 375 and 1440 wide.
- [ ] **Step 6: Commit** `feat: add the WhatsApp campaigns page`

---

### Task 13: Test send to one number

**Files:**
- Create: `src/app/api/admin/whatsapp/messages/[id]/test/route.ts`
- Modify: the messages page (a phone field and `שליחת ניסיון` on approved messages)
- Test: `route.test.ts`, the messages page test

**Interfaces:**
- Produces: `POST { phone: string }` gives 200 `{ sent: boolean }`, where `sent` is false in dry run.

- [ ] **Step 1: Write the failing tests**: 401; a bad phone gives 400 with `POPUP_PHONE_ERROR`; a number that is not on the list, or opted out, gives 409 `אפשר לשלוח ניסיון רק למספר שנרשם לוואטסאפ דרך האתר.`; a message that is not approved gives 409; quiet hours give 409 `אי אפשר לשלוח בלילה ובשבת.`; dry run sends nothing and logs the masked phone; a real send uses the same template, image and name as a campaign would; a Meta refusal shows `pauseNote(code)`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** with `templateSendInput`. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: try a WhatsApp message on one number first`

---

### Task 14: Read Meta's failed deliveries

**Files:**
- Modify: `src/lib/whatsapp/meta-payload.ts`, `src/app/api/webhooks/whatsapp/route.ts`, `src/lib/wa-marketing/campaigns.ts`
- Create: `src/lib/wa-marketing/failed-delivery.ts`
- Test: `meta-payload.test.ts`, `failed-delivery.test.ts` (real SQL), the webhook `route.test.ts`

**Interfaces:**
- Produces: `parseFailedDeliveries(body: unknown): FailedDelivery[]` with `FailedDelivery { wamid: string; phoneNumberId: string; code: number | null }`; `failSentMessage(wamid: string, code: number | null): Promise<{ campaignId: number; phone: string } | null>` (only a row in status `sent`); `handleFailedDelivery(failure: FailedDelivery, ownPhoneNumberId: string): Promise<void>`.

A report that arrives before its message id was saved finds no row and is dropped. That window is milliseconds, and the only cost is a "נשלח" that should have been "נכשלו".

- [ ] **Step 1: Write the failing tests**

```ts
it('reads failed statuses and ignores sent, delivered and read', () => {
  // value.statuses: [{ id, status: 'failed', errors: [{ code: 131049 }] }, { id, status: 'read' }]
});
it('a malformed status never throws and never drops the messages beside it', () => {});
it('131049 turns the person from sent to failed, so a later campaign may try again', async () => {});
it('131042 also pauses the campaign', async () => {});
it('131050 also adds the number to the do-not-message list', async () => {});
it('a report for another number, or for a message that is not a campaign (a cart reminder), changes nothing', async () => {});
it('the same report twice changes nothing the second time', async () => {});
// Route: a database error answers 500, so Meta sends the report again.
```

- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run with the full suite.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: show WhatsApp messages Meta could not deliver`

---

### Task 15: Release 2 goes live (human steps)

- [ ] **Step 1:** Full suite, `npx tsc --noEmit`, `npm run lint`, `npm run build`. All clean. Open the PR.
- [ ] **Step 2:** In Vercel: create a public Blob store and connect it to the project; add `WHATSAPP_WABA_ID`, `WHATSAPP_APP_ID` (the hub's Meta app) and `CAMPAIGN_DAILY_CAP` (the limit from Task 5, less about 50 for cart reminders) to production. Merge.
- [ ] **Step 3:** Still in dry run, send two messages for approval, one without an image and one with. Expected: both "בבדיקה של Meta". This proves the hub's token may create templates and upload images, which nothing before it does. If only the image one fails, the rest is usable without images.
- [ ] **Step 4:** Once approved, run a trial campaign. Expected: every person counted under "ניסיון", and masked phones only in the logs.
- [ ] **Step 5:** Before the first real send: a payment method is on the WhatsApp account, the cart reminder dry run has been reviewed, and the user sets `WHATSAPP_DRY_RUN=false`. **This turns on the cart reminders too.**
- [ ] **Step 6:** Send a test message to the developer's number: image, name and button are right, and "הסרה מרשימה" gives the confirmation and adds the number to the removal list. Then the client sends her first campaign.

## Not in this plan

Tags or more than one audience, scheduling a campaign for later, delivered and read counts, editing an approved message (she copies it instead), and an inbox.
