# Email Campaigns Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The shop writes, tests and sends a marketing email to the club from the admin, and sees who got it, clicked, bounced or unsubscribed.

**Architecture:** Our own tables hold each email and its recipients. An every-minute cron claims up to 100 people at a time and sends them through Resend's batch endpoint, following the WhatsApp campaign loop in `src/lib/wa-marketing/`. Clicks come back through our own redirect link, bounces and spam complaints through a signed Resend webhook, unsubscribes through the existing link.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Neon Postgres (`sql` from `@/lib/db`), Resend REST API over `fetch`, Vercel Blob, Vercel Cron, Vitest with PGlite (`src/test/pg.ts`), Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-16-email-campaigns-design.md`. Mockups (exact Hebrew copy and layout for every screen and for the email): `docs/superpowers/specs/2026-12-16-email-campaigns-mockups/` (open in a browser; the example numbers in them are not real).

## Global Constraints

- Subject always starts with `פרסומת: `, added by code, never typed. A test send puts `בדיקה · ` before that: `בדיקה · פרסומת: <subject>`.
- Footer, in this order: `KidCode, ספרי מדע וטכנולוגיה לילדים`; the shop's postal address; `kidcode.org.il`; `קיבלת את המייל כי הצטרפת למועדון KidCode.`; the link `להסרה מרשימת התפוצה` in ink `#545454`, underlined.
- The postal address is the constant `SHOP_POSTAL_ADDRESS` in `src/lib/email-campaigns/shop.ts`. While it is empty, test sends and real sends are refused (dry runs may run).
- Every campaign email carries `List-Unsubscribe: <url>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, with the person's own link.
- Who gets it: `club_members.unsubscribed_at IS NULL` and no `email_bounces` row; for `non_buyers` also no order whose `LOWER(TRIM(email))` matches and whose status is `PAID`, `SHIPPED` or `DELIVERED`.
- Nothing is sent while `isQuietHours(now)` (`src/lib/quiet-hours.ts`) is true.
- `EMAIL_CAMPAIGN_BATCH_SIZE`: default 100, accepted 1 to 100; one batch per cron run.
- Rows in `sending` for more than 10 minutes become `unknown` and are never resent.
- Bounce guard: when a campaign has 100 or more sent and bounced × 100 ≥ sent × 3, it pauses.
- Test sends: at most 10 per email per hour.
- At most one campaign is `sending` or `paused` at a time.
- `EMAIL_CAMPAIGN_DRY_RUN` is on unless it is exactly `false`. Test sends are always real.
- The button link adds `utm_source=email&utm_medium=club&utm_campaign=<id>`.
- Button label at most 25 characters; button URL must be `https:`.
- Images: JPEG or PNG only, stored in the Blob folder `email-images`.
- Resend over `fetch` to `https://api.resend.com/emails/batch`. No new runtime dependencies.
- Logs and stored notes never contain an address: pass errors through `describeError` / `redact` (`src/lib/cart-sequence/redact.ts`).
- Admin UI in Hebrew, RTL, phone first, with the existing admin components and look; copy from the mockups folder.
- The repo is public: no account ids, keys, store ids or private names in code, tests, docs or commits.
- DB tests use the in-memory Postgres: mock `@/lib/db` to a helper's `sql`, as `src/lib/wa-marketing/campaigns.test-helpers.ts` does.
- Commits: conventional (`feat:`, `test:`, `chore:`), no attribution lines.

## Review Focus

1. Two cron runs at once (a slow run, or Vercel firing twice): their claims must not overlap, so nobody gets the email twice. Test in Task 6.
2. One address written differently in `club_members`, `orders` and Resend's webhook (case, spaces): unsubscribe, buyer and bounce checks must still match. Tests in Tasks 6 and 10.
3. The draft edited in another tab after the test send: starting must be refused, so what goes out is what was checked. Test in Task 6.
4. A bounce event that arrives before the recipient row has its Resend id: the bounce still lands, by address and by the campaign tag. Test in Task 10.
5. A subject or first name with quotes, `<`, emoji or Hebrew punctuation: HTML escaped, JSON payload unchanged, the display name safe for the `To` header. Tests in Tasks 3 and 4.

---

## File Structure

- `scripts/email-campaign-schema.mjs`: the new tables, one idempotent statement per item, shared by the create script and the tests.
- `scripts/create-email-campaign-tables.mjs`: runs the schema on a database.
- `scripts/load-email-bounces.mjs`: loads earlier bounces into `email_bounces`.
- `src/lib/email-campaigns/`
  - `types.ts`: shared types.
  - `content.ts`: content limits, readiness problems, the subject prefixes, the first-name token.
  - `shop.ts`: footer constants and `isSenderReady`.
  - `config.ts`: dry run and batch size from the environment.
  - `links.ts`: signed click links, the campaign unsubscribe link, UTM tags.
  - `render.ts`: the email's subject, HTML, text and headers. Pure; also used by the admin preview.
  - `resend-batch.ts`: one batch call to Resend, its answer sorted into kinds.
  - `drafts.ts`: saving, loading, listing, deleting, copying, marking tested.
  - `campaigns.ts`: the audience, starting, claims, results of sends, housekeeping, pause, resume, stop, results, clicks and unsubscribes.
  - `drain.ts`: one run of the sender.
  - `webhook-signature.ts` and `events.ts`: the Resend webhook.
  - `campaigns.test-helpers.ts`: the test database and row helpers.
- `src/app/api/cron/email-drain-campaigns/route.ts`, `src/app/api/email/click/route.ts`, `src/app/api/webhooks/resend/route.ts`, `src/app/api/club/unsubscribe/route.ts` (changed).
- `src/app/api/admin/emails/`: `route.ts`, `attention/route.ts`, `drafts/route.ts`, `[id]/route.ts`, `[id]/copy/route.ts`, `[id]/test/route.ts`, `[id]/send/route.ts`, `[id]/stop/route.ts`, `[id]/resume/route.ts`.
- `src/lib/admin/emails-api.ts`: the admin screens' calls.
- `src/components/admin/emails/`: the screens' components.
- `src/app/admin/emails/`: `layout.tsx`, `page.tsx`, `new/page.tsx`, `[id]/page.tsx`, `[id]/check/page.tsx`, `[id]/send/page.tsx`.
- Changed: `src/lib/admin/path.ts`, `src/components/admin/areas.ts`, `src/components/admin/AdminMenu.tsx`, `src/components/admin/AttentionProvider.tsx`, `src/lib/email.ts` (export `sanitizeDisplayName`), `src/test/global-setup.ts`, `src/test/pg.ts`, `vercel.json`.

---

### Task 1: Tables

**Files:**
- Create: `scripts/email-campaign-schema.mjs`, `scripts/create-email-campaign-tables.mjs`
- Modify: `src/test/global-setup.ts` (load `EMAIL_CAMPAIGN_SCHEMA` after `MARKETING_SCHEMA`), `src/test/pg.ts` (add the three tables to `TABLES`, children first)
- Test: `src/lib/email-campaigns/schema.test.ts`

**Interfaces:**
- Produces: `EMAIL_CAMPAIGN_SCHEMA: string[]`. Tables:
  - `email_campaigns`: `id bigserial PK`, `draft_key text UNIQUE` (the screen that first saved it), `name`, `subject`, `preheader`, `headline`, `body`, `button_label`, `button_url` (all `text NOT NULL DEFAULT ''`), `image_url text`, `status text NOT NULL CHECK (status IN ('draft','sending','paused','done')) DEFAULT 'draft'`, `audience text CHECK (audience IN ('all','non_buyers'))`, `dry_run boolean NOT NULL DEFAULT false`, `note text NOT NULL DEFAULT ''`, `revision int NOT NULL DEFAULT 1`, `editor text NOT NULL DEFAULT ''`, `tested_revision int`, `created_at`, `updated_at` (`timestamptz NOT NULL DEFAULT now()`), `started_at timestamptz`, `finished_at timestamptz`.
  - Unique partial index `email_campaigns_one_open ON email_campaigns ((true)) WHERE status IN ('sending','paused')`.
  - `email_campaign_recipients`: `campaign_id bigint REFERENCES email_campaigns ON DELETE CASCADE`, `email text`, `first_name text NOT NULL DEFAULT ''`, `status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','dry_run','failed','unknown','skipped','cancelled'))`, `attempts int NOT NULL DEFAULT 0`, `claimed_at`, `sent_at`, `resend_id text`, `last_error text NOT NULL DEFAULT ''`, `clicked_at`, `bounced_at`, `complained_at`, `unsubscribed_at` (timestamptz), `PRIMARY KEY (campaign_id, email)`. Indexes: queued rows by campaign, `claimed_at`, `resend_id` where not null, `email`.
  - `email_bounces`: `email text PRIMARY KEY`, `bounced_at timestamptz NOT NULL DEFAULT now()`, `source text NOT NULL`.

- [ ] **Step 1: Write the failing test**

```ts
it('allows only one open campaign at a time', async () => {
  await sql`INSERT INTO email_campaigns (status) VALUES ('sending')`;
  await expect(sql`INSERT INTO email_campaigns (status) VALUES ('paused')`).rejects.toThrow();
  await sql`INSERT INTO email_campaigns (status) VALUES ('done'), ('draft')`;
});
it('rejects an unknown recipient status', async () => {
  const [{ id }] = await sql`INSERT INTO email_campaigns DEFAULT VALUES RETURNING id`;
  await expect(sql`INSERT INTO email_campaign_recipients (campaign_id, email, status) VALUES (${id}, 'a@x.test', 'lost')`).rejects.toThrow();
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/lib/email-campaigns/schema.test.ts`
Expected: FAIL, the table does not exist.

- [ ] **Step 3: Write the schema and the create script.** The script follows `scripts/create-whatsapp-marketing-tables.mjs`: reads `DATABASE_URL`, runs each statement, prints one line.

- [ ] **Step 4: Run the test and the whole suite.** Run: `npx vitest run`. Expected: PASS.

- [ ] **Step 5: Commit**: `git add scripts/email-campaign-schema.mjs scripts/create-email-campaign-tables.mjs src/test src/lib/email-campaigns/schema.test.ts && git commit -m "feat: tables for email campaigns"`

---

### Task 2: Content rules, footer, config and links

**Files:**
- Create: `src/lib/email-campaigns/types.ts`, `content.ts`, `shop.ts`, `config.ts`, `links.ts`
- Test: `content.test.ts`, `config.test.ts`, `links.test.ts` next to them

**Interfaces:**
- Produces, `types.ts`:
  - `EmailContent { name; subject; preheader; headline; body; buttonLabel; buttonUrl: string; imageUrl: string | null }`
  - `Audience = 'all' | 'non_buyers'`; `CampaignStatus = 'draft' | 'sending' | 'paused' | 'done'`; `RecipientStatus` as in Task 1.
  - `EmailCampaign { id: number; content: EmailContent; status: CampaignStatus; audience: Audience | null; dryRun: boolean; note: string; revision: number; testedRevision: number | null; createdAt; updatedAt: string; startedAt; finishedAt: string | null }`
  - `EmailListRow { id; name; subject; imageUrl; status; note; dryRun; updatedAt; startedAt; finishedAt; total: number; handled: number; sent: number; clicked: number }` (`handled` = every row not `queued`/`sending`).
  - `EmailResults { total; sent; dryRun; failed; unknown; skipped; cancelled; bounced; clicked; unsubscribed; complained: number }`
  - `EmailProblem { field: keyof EmailContent; text: string }`
- Produces, `content.ts`: `LIMITS = { name: 80, subject: 120, preheader: 150, headline: 120, body: 5000, buttonLabel: 25, buttonUrl: 2000 }`; `SUBJECT_PREFIX = 'פרסומת: '`; `TEST_PREFIX = 'בדיקה · '`; `NAME_TOKEN = '«שם פרטי»'`; `fullSubject(subject: string, kind: 'real' | 'test'): string`; `applyName(text: string, firstName: string): string`; `emailProblems(content: EmailContent): EmailProblem[]`.
- Produces, `shop.ts`: `SHOP_NAME_LINE`, `SHOP_POSTAL_ADDRESS = ''`, `SHOP_SITE = 'kidcode.org.il'`, `SENDER_NOT_READY` (Hebrew message), `isSenderReady(address?: string): boolean`.
- Produces, `config.ts`: `loadEmailCampaignConfig(env?: Record<string, string | undefined>): { dryRun: boolean; batchSize: number }`.
- Produces, `links.ts`: `clickUrl(campaignId: number, email: string): string`; `readClick(params: URLSearchParams): { campaignId: number; email: string } | null`; `campaignUnsubscribeUrl(email: string, campaignId: number): string`; `withUtm(url: string, campaignId: number): string`.

- [ ] **Step 1: Write the failing tests**

```ts
// content.test.ts
expect(fullSubject(' חידה לכל ערב ', 'real')).toBe('פרסומת: חידה לכל ערב');
expect(fullSubject('חידה', 'test')).toBe('בדיקה · פרסומת: חידה');
expect(applyName('היי «שם פרטי»,', 'דנה')).toBe('היי דנה,');
expect(applyName('היי «שם פרטי»,', '  ')).toBe('היי,');
expect(emailProblems({ ...ready, buttonUrl: 'http://kidcode.org.il' })).toEqual([{ field: 'buttonUrl', text: 'הקישור צריך להתחיל ב-https://' }]);
expect(emailProblems({ ...ready, buttonLabel: 'א'.repeat(26) })[0].field).toBe('buttonLabel');
expect(emailProblems({ ...ready, subject: '' })[0]).toEqual({ field: 'subject', text: 'צריך למלא את השדה הזה.' });
expect(emailProblems({ ...ready, preheader: '', imageUrl: null, name: '' })).toEqual([]);
// config.test.ts
expect(loadEmailCampaignConfig({})).toEqual({ dryRun: true, batchSize: 100 });
expect(loadEmailCampaignConfig({ EMAIL_CAMPAIGN_DRY_RUN: 'false', EMAIL_CAMPAIGN_BATCH_SIZE: '40' })).toEqual({ dryRun: false, batchSize: 40 });
expect(loadEmailCampaignConfig({ EMAIL_CAMPAIGN_DRY_RUN: 'FALSE', EMAIL_CAMPAIGN_BATCH_SIZE: '500' })).toEqual({ dryRun: true, batchSize: 100 });
// links.test.ts (UNSUBSCRIBE_SECRET stubbed)
const url = new URL(clickUrl(7, 'Dana@X.test'));
expect(readClick(url.searchParams)).toEqual({ campaignId: 7, email: 'dana@x.test' });
url.searchParams.set('c', '8');
expect(readClick(url.searchParams)).toBeNull();
expect(campaignUnsubscribeUrl('a@x.test', 7)).toMatch(/\/api\/club\/unsubscribe\?e=.+&t=.+&c=7$/);
expect(withUtm('https://www.kidcode.org.il/products/riddles?x=1#top', 7)).toBe('https://www.kidcode.org.il/products/riddles?x=1&utm_source=email&utm_medium=club&utm_campaign=7#top');
```

Required fields: subject, headline, body, buttonLabel, buttonUrl. Too long: `עד ${n} תווים.`

- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/lib/email-campaigns`. Expected: FAIL, modules missing.

- [ ] **Step 3: Implement.** `applyName` removes the token with one space before it when the name is blank. The click signature is an HMAC-SHA256 with `UNSUBSCRIBE_SECRET` over `click:<campaignId>:<lowercased email>`, compared with `timingSafeEqual`; no secret means `readClick` returns null. The address travels base64url-encoded like the unsubscribe link (`src/lib/unsubscribe.ts`), with the same base URL rule. `withUtm` sets the three parameters, replacing any already there.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit**: `git commit -m "feat: email campaign content rules and links"`

---

### Task 3: The email itself

**Files:**
- Create: `src/lib/email-campaigns/render.ts`
- Test: `src/lib/email-campaigns/render.test.ts`

**Interfaces:**
- Consumes: `EmailContent`, `fullSubject`, `applyName`, the `shop.ts` constants, `escapeHtml` from `src/lib/welcome-email.ts`.
- Produces: `renderCampaignEmail(input: { content: EmailContent; firstName: string; links: { click: string; unsubscribe: string }; kind: 'real' | 'test' }): { subject: string; html: string; text: string; headers: Record<string, string> }`.

- [ ] **Step 1: Write the failing tests**

```ts
it('always starts the subject with the prefix', () => expect(render({ subject: 'חידה' }).subject).toBe('פרסומת: חידה'));
it('escapes everything the shop typed', () => {
  const { html } = render({ headline: '<b>"חידה"</b>', body: 'a & b' }, 'דנה <x>');
  expect(html).not.toContain('<b>"חידה"</b>');
  expect(html).toContain('&lt;b&gt;&quot;חידה&quot;&lt;/b&gt;');
  expect(html).toContain('a &amp; b');
});
it('turns blank lines into paragraphs and applies the first name', () => {
  const { html } = render({ body: 'היי «שם פרטי»,\n\nשורה שנייה' }, 'דנה');
  expect(html.match(/<p /g)?.length).toBeGreaterThanOrEqual(2);
  expect(html).toContain('היי דנה,');
});
it('carries the footer, the hidden preheader and both links', () => {
  const { html, text } = render({ preheader: 'שורה קצרה' });
  for (const line of ['KidCode, ספרי מדע וטכנולוגיה לילדים', 'kidcode.org.il', 'קיבלת את המייל כי הצטרפת למועדון KidCode.', 'להסרה מרשימת התפוצה'])
    expect(html).toContain(line);
  expect(html).toContain('href="https://click.test/1"');
  expect(html).toContain('href="https://unsub.test/1"');
  expect(text).toContain('https://click.test/1');
  expect(text).toContain('https://unsub.test/1');
  expect(html).toMatch(/display:none[^>]*>שורה קצרה</);
});
it('sets the one-click unsubscribe headers', () => {
  expect(render({}).headers).toEqual({ 'List-Unsubscribe': '<https://unsub.test/1>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
});
it('shows the image only when there is one, with the headline as its alt', () => {
  expect(render({ imageUrl: null }).html).not.toContain('<img');
  expect(render({ imageUrl: 'https://blob.test/a.png', headline: 'חידה לכל נר' }).html).toContain('alt="חידה לכל נר"');
});
```

`render(partial, firstName = '')` is a local helper over a ready content object with links `https://click.test/1` and `https://unsub.test/1`.

- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/lib/email-campaigns/render.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.** Table layout with inline styles, as `buildWelcomeEmailHtml` does; order: hidden preheader, image (512 wide), headline, body paragraphs, button, footer. Colors: cream `#fefce8`, ink `#545454`, pink `#ec4899`. The text version holds the headline, the paragraphs, the button label with the click link, the footer lines and the unsubscribe link.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit**: `git commit -m "feat: render campaign emails"`

---

### Task 4: One batch call to Resend

**Files:**
- Create: `src/lib/email-campaigns/resend-batch.ts`
- Modify: `src/lib/email.ts` (export `sanitizeDisplayName`, no other change)
- Test: `src/lib/email-campaigns/resend-batch.test.ts`

**Interfaces:**
- Produces: `OutgoingEmail { to: string; toName: string; subject: string; html: string; text: string; headers: Record<string, string>; campaignId: number }`; `BatchResult = { kind: 'sent'; ids: string[] } | { kind: 'invalid'; message: string } | { kind: 'rate-limited' } | { kind: 'quota'; period: 'daily' | 'monthly' } | { kind: 'auth' } | { kind: 'not-configured' } | { kind: 'unknown'; message: string }`; `sendBatch(emails: OutgoingEmail[], options: { idempotencyKey: string; fetchFn?: typeof fetch; env?: Record<string, string | undefined> }): Promise<BatchResult>`.

- [ ] **Step 1: Confirm Resend's answers.** Look up, with Context7 (`/websites/resend`): the batch endpoint's success body, the `Idempotency-Key` header and its window, and the error body for `daily_quota_exceeded`, `monthly_quota_exceeded`, rate limits and validation. Put what you find in a comment at the top of the file with the doc link. If it contradicts this task, follow the docs and note it in your report.

- [ ] **Step 2: Write the failing tests** (a fake `fetchFn` records the request)

```ts
it('sends one request with every email, the key and the campaign tag', async () => {
  await sendBatch([email({ subject: 'פרסומת: "חידה" 🎁', toName: 'דנה <x>' })], { idempotencyKey: 'k1', fetchFn, env });
  const [url, init] = calls[0];
  expect(url).toBe('https://api.resend.com/emails/batch');
  expect(init.headers['Idempotency-Key']).toBe('k1');
  const [sent] = JSON.parse(init.body);
  expect(sent.subject).toBe('פרסומת: "חידה" 🎁');
  expect(sent.to).toEqual(['דנה x <dana@x.test>']);
  expect(sent.tags).toEqual([{ name: 'campaign', value: '7' }]);
  expect(sent.from).toBe('KidCode <shop@x.test>');
});
it.each([
  [200, { data: [{ id: 'r1' }] }, { kind: 'sent', ids: ['r1'] }],
  [422, { name: 'validation_error', message: 'bad' }, { kind: 'invalid', message: 'bad' }],
  [429, { name: 'daily_quota_exceeded' }, { kind: 'quota', period: 'daily' }],
  [429, { name: 'monthly_quota_exceeded' }, { kind: 'quota', period: 'monthly' }],
  [429, { name: 'rate_limit_exceeded' }, { kind: 'rate-limited' }],
  [401, {}, { kind: 'auth' }],
  [500, {}, { kind: 'unknown', message: expect.any(String) }],
])('sorts %s into its kind', async (status, body, expected) => expect(await answer(status, body)).toEqual(expected));
it('is unknown when the line drops or the ids do not match the emails', async () => { /* fetch throws; 200 with 0 ids for 1 email */ });
it('is not configured without RESEND_API_KEY or EMAIL_FROM', async () => { /* no fetch call */ });
it('never puts an address in the message it returns', async () => { /* 500 body echoing dana@x.test -> message has [email] */ });
```

- [ ] **Step 3: Run them to verify they fail.** Run: `npx vitest run src/lib/email-campaigns/resend-batch.test.ts`. Expected: FAIL.

- [ ] **Step 4: Implement.** From is `${EMAIL_FROM_NAME || 'KidCode'} <${EMAIL_FROM}>`; the display name goes through `sanitizeDisplayName`; a 20 second timeout (`AbortSignal.timeout`); messages through `redact`.

- [ ] **Step 5: Run the tests.** Expected: PASS.

- [ ] **Step 6: Commit**: `git commit -m "feat: Resend batch sending for campaigns"`

---

### Task 5: Drafts

**Files:**
- Create: `src/lib/email-campaigns/drafts.ts`, `src/lib/email-campaigns/campaigns.test-helpers.ts`
- Test: `src/lib/email-campaigns/drafts.test.ts`

**Interfaces:**
- Produces: `saveEmailDraft(input: { id: number | null; revision: number | null; editor: string; content: EmailContent }): Promise<{ id: number; revision: number } | null>`; `loadEmail(id: number): Promise<EmailCampaign | null>`; `listEmails(): Promise<EmailListRow[]>`; `deleteDraft(id: number): Promise<boolean>`; `copyEmail(id: number, editor: string): Promise<number | null>`; `markTested(id: number, revision: number): Promise<boolean>`.
- Produces, helpers: `useEmailDb()`, `sql`, `addMember(email, firstName?, opts?: { unsubscribed?: boolean })`, `addOrder(email, status)`, `addBounce(email)`, `addDraft(content?: Partial<EmailContent>): Promise<number>`, `recipientRow(campaignId, email)`.

- [ ] **Step 1: Write the failing tests**

```ts
it('a first save that arrives twice is still one draft', async () => {
  const a = await saveEmailDraft({ id: null, revision: null, editor: 'e1', content });
  const b = await saveEmailDraft({ id: null, revision: null, editor: 'e1', content });
  expect(b!.id).toBe(a!.id);
  expect(b!.revision).toBe(2);
});
it('a screen that saw an older text does not write over a newer one', async () => {
  const { id } = (await saveEmailDraft({ id: null, revision: null, editor: 'e1', content }))!;
  await saveEmailDraft({ id, revision: 1, editor: 'e1', content });            // revision 2
  expect(await saveEmailDraft({ id, revision: 1, editor: 'e2', content })).toBeNull();
});
it('a sent email can be neither saved, deleted nor marked tested', async () => { /* status 'done' -> null / false / false */ });
it('marking tested needs the current revision', async () => { /* markTested(id, 1) after revision 2 -> false; (id, 2) -> true; loadEmail.testedRevision === 2 */ });
it('a copy is a new untested draft with the same content', async () => { /* copyEmail(doneId, 'e3') -> new id, status draft, testedRevision null, same subject */ });
it('lists open campaigns first, then drafts by last change, then sent ones by finish', async () => { /* order of ids */ });
it('counts each listed email\'s people, handled, sent and clicks', async () => { /* rows inserted directly */ });
```

- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/lib/email-campaigns/drafts.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement**, following `saveDraft` in `src/lib/wa-marketing/drafts.ts`: a new draft is an insert keyed by `draft_key = editor` (`ON CONFLICT (draft_key) DO UPDATE ... WHERE status = 'draft' AND editor = <editor>`); an existing one updates only while `status = 'draft'` and `(revision = <revision> OR editor = <editor>)`; every save bumps `revision` and `updated_at`. Text is trimmed on save. A copy's name is the original's name.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit**: `git commit -m "feat: email campaign drafts"`

---

### Task 6: Campaigns: audience, start, claims and results

**Files:**
- Create: `src/lib/email-campaigns/campaigns.ts`
- Test: `campaigns.audience.test.ts`, `campaigns.claims.test.ts`, `campaigns.housekeeping.test.ts` (same folder)

**Interfaces:**
- Consumes: `markTested`, the helpers from Task 5.
- Produces:
  - `MAX_ATTEMPTS = 3`; `STUCK_AFTER_MINUTES = 10`; `BOUNCE_GUARD = { minSent: 100, percent: 3 }`.
  - `countAudiences(): Promise<{ all: number; nonBuyers: number }>`; `countAudience(audience: Audience): Promise<number>`.
  - `startCampaign(input: { id: number; audience: Audience; confirmedCount: number; revision: number; dryRun: boolean }): Promise<boolean>`.
  - `whyNotStarted(input: same as above): Promise<{ kind: 'not-draft' | 'not-tested' | 'other-open' | 'unclear' } | { kind: 'count'; count: number }>`.
  - `Recipient { campaignId: number; email: string; attempts: number }`; `ClaimedEmail extends Recipient { firstName: string; content: EmailContent }`.
  - `claimBatch(limit: number, dryRun: boolean): Promise<ClaimedEmail[]>`.
  - `markSent(rows: Recipient[], ids: string[]): Promise<void>` (pairs by index); `markTrial(rows: Recipient[])`; `markFailed(row: Recipient, note: string)`; `markUnknown(rows: Recipient[], note: string)`; `requeue(rows: Recipient[], note: string)`.
  - `expireStuck(): Promise<number>`; `skipRefused(): Promise<number>`; `pauseIfBouncing(): Promise<boolean>`; `finishDrained(dryRun: boolean): Promise<void>`.
  - `pauseCampaign(id: number, note: string)`; `resumeCampaign(id: number): Promise<boolean>`; `stopCampaign(id: number): Promise<number | null>` (people cancelled; null when it was not open).
  - `openCampaign(): Promise<{ id: number; status: 'sending' | 'paused'; note: string } | null>`; `buttonTarget(id: number): Promise<string | null>`; `emailResults(id: number): Promise<EmailResults>`.
  - `recordClick(campaignId: number, email: string)`; `recordUnsubscribe(campaignId: number, email: string)`.
  - Pause notes, exported as `PAUSE_NOTE = { quotaDaily, quotaMonthly, auth, bounces }` and `UNKNOWN_NOTE`, Hebrew, as in the spec: quota and key problems tell the shop what to do before "להמשיך"; `bounces` says many emails did not arrive and sending stopped to protect the order emails.

- [ ] **Step 1: Write the failing tests**

```ts
// audience
it('counts the club without the unsubscribed and the bounced', async () => { /* 3 members, 1 unsubscribed, 1 bounced -> all: 1 */ });
it('counts as buyers only paid, shipped or delivered orders, whatever the case or spaces', async () => {
  await addMember('dana@x.test'); await addOrder(' Dana@X.test ', 'SHIPPED');
  await addMember('noa@x.test');  await addOrder('noa@x.test', 'PENDING');
  expect(await countAudiences()).toEqual({ all: 2, nonBuyers: 1 });
});
it('starts only with the count the shop confirmed, the tested revision and nothing else open', async () => {
  const id = await addDraft(); await markTested(id, 1); await addMember('a@x.test');
  expect(await startCampaign({ id, audience: 'all', confirmedCount: 2, revision: 1, dryRun: false })).toBe(false);
  expect(await whyNotStarted({ id, audience: 'all', confirmedCount: 2, revision: 1, dryRun: false })).toEqual({ kind: 'count', count: 1 });
  expect(await startCampaign({ id, audience: 'all', confirmedCount: 1, revision: 1, dryRun: false })).toBe(true);
  expect((await recipientRow(id, 'a@x.test')).status).toBe('queued');
});
it('refuses a draft changed after its test send', async () => { /* save again -> revision 2, tested 1 -> false, kind 'not-tested' */ });
it('refuses while another campaign is open', async () => { /* kind 'other-open' */ });
// claims
it('two runs at once never claim the same person', async () => {
  // 150 queued; Promise.all([claimBatch(100, false), claimBatch(100, false)])
  // -> together 150, no email twice
});
it('skips at claim time anyone who unsubscribed or bounced since the start', async () => { /* claimBatch returns neither */ });
it('a result changes only the row of the claim that made it', async () => { /* markSent with an old attempts value changes nothing */ });
it('a person requeued for the third time is failed', async () => { /* attempts 3 -> requeue -> 'failed' */ });
// housekeeping
it('a row stuck in sending for more than 10 minutes becomes unknown, never queued', async () => { /* claimed_at 11 min ago */ });
it('pauses a campaign once 3% of at least 100 sent bounced', async () => {
  // 100 sent, 2 bounced -> false; 3 bounced -> true, status 'paused', note PAUSE_NOTE.bounces
});
it('stopping cancels the people not yet sent and closes the campaign', async () => { /* returns count, status 'done' */ });
it('a campaign with nobody left is done', async () => { /* finishDrained */ });
it('records the first click and an unsubscribe on the campaign row only', async () => { /* second click keeps first time; unknown pair is a no-op */ });
```

- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/lib/email-campaigns/campaigns`. Expected: FAIL.

- [ ] **Step 3: Implement**, following `src/lib/wa-marketing/campaigns.ts`: one audience fragment for counting and for queuing; `startCampaign` is one statement that updates the draft and inserts the rows only when status is `draft`, `revision` and `tested_revision` both equal the given revision, the audience count equals the confirmed count and is above zero, and no campaign is open (the unique index backs this up; treat its conflict as `false`). `claimBatch` uses `FOR UPDATE OF ... SKIP LOCKED`, excludes the refused, orders by campaign start then email, and returns the campaign content with each row. Every result write checks `attempts` and the status it expects.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit**: `git commit -m "feat: email campaign audience, claims and results"`

---

### Task 7: The sender loop

**Files:**
- Create: `src/lib/email-campaigns/drain.ts`
- Test: `src/lib/email-campaigns/drain.test.ts` (fake store, fake send)

**Interfaces:**
- Consumes: the Task 6 store functions, `renderCampaignEmail`, `clickUrl`, `campaignUnsubscribeUrl`, `BatchResult`, `OutgoingEmail`, `isQuietHours`.
- Produces: `EmailDrainSummary { held: 'quiet' | 'sender' | null; stopped: 'rate-limited' | 'quota' | 'auth' | 'unknown' | 'bounces' | null; sent; trial; failed; unknown: number }`; `EmailDrainDeps { store: Pick<typeof campaigns, 'expireStuck' | 'skipRefused' | 'pauseIfBouncing' | 'claimBatch' | 'markSent' | 'markTrial' | 'markFailed' | 'markUnknown' | 'requeue' | 'pauseCampaign' | 'finishDrained'>; send(emails: OutgoingEmail[], key: string): Promise<BatchResult>; dryRun: boolean; batchSize: number; senderReady: boolean; now?: () => Date; newKey?: () => string; logger?: Pick<Console, 'info' | 'warn' | 'error'> }`; `drainEmailCampaigns(deps: EmailDrainDeps): Promise<EmailDrainSummary>`.

- [ ] **Step 1: Write the failing tests**

```ts
it('sends nothing in quiet time', async () => { /* Friday 17:00 Israel -> held 'quiet', no claim */ });
it('holds real sends while the shop address is missing, but runs a dry run', async () => { /* senderReady false */ });
it('marks a dry run without sending', async () => { /* markTrial called, send not called */ });
it('marks everyone sent with their own id', async () => { /* ids r1, r2 */ });
it('gives every email its own name, click link and unsubscribe link', async () => { /* inspect OutgoingEmail[] */ });
it('sends a refused batch again one by one, failing only the bad address', async () => {
  // batch -> invalid; singles: ok, invalid, ok -> sent 2, failed 1, keys k/0, k/1, k/2
});
it('requeues on a rate limit and ends the run', async () => {});
it('requeues and pauses on quota or a rejected key, with the matching note', async () => {});
it('retries an unknown answer once with the same key, then marks unknown', async () => { /* keys equal */ });
it('stops when the bounce guard pauses the campaign', async () => { /* pauseIfBouncing true -> stopped 'bounces', no claim */ });
it('closes finished campaigns even after a failure', async () => { /* store.markSent throws -> finishDrained still called */ });
```

- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/lib/email-campaigns/drain.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement**, in the shape of `src/lib/wa-marketing/drain.ts`: quiet check, then the sender check (only when not a dry run), housekeeping, the bounce guard, one claim of `batchSize`, one send, the result handling from the spec, `finishDrained` in `finally`, one log line with the summary (no addresses).

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit**: `git commit -m "feat: email campaign sender loop"`

---

### Task 8: The cron route

**Files:**
- Create: `src/app/api/cron/email-drain-campaigns/route.ts`
- Modify: `vercel.json` (add `{ "path": "/api/cron/email-drain-campaigns", "schedule": "* * * * *" }`)
- Test: `src/app/api/cron/email-drain-campaigns/route.test.ts`

**Interfaces:**
- Consumes: `drainEmailCampaigns`, `loadEmailCampaignConfig`, `sendBatch`, `isSenderReady`, the store.

- [ ] **Step 1: Write the failing tests**: 401 without `Authorization: Bearer <CRON_SECRET>` and when `CRON_SECRET` is unset; with it, the loop runs with the config's `dryRun` and `batchSize` and the answer is its summary; a thrown error answers 500 with no address in the log.
- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/app/api/cron/email-drain-campaigns`. Expected: FAIL.
- [ ] **Step 3: Implement**, like `src/app/api/cron/wa-drain-campaigns/route.ts`, `maxDuration = 60`.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat: cron for email campaigns"`

---

### Task 9: Click link and unsubscribe count

**Files:**
- Create: `src/app/api/email/click/route.ts`
- Modify: `src/app/api/club/unsubscribe/route.ts`
- Test: `src/app/api/email/click/route.test.ts`, `src/app/api/club/unsubscribe/route.test.ts` (new)

**Interfaces:**
- Consumes: `readClick`, `withUtm`, `buttonTarget`, `recordClick`, `recordUnsubscribe`.

- [ ] **Step 1: Write the failing tests**

```ts
it('records the click and goes to the stored target with the UTM tags', async () => { /* 302, Location withUtm(target, 7), recordClick(7, 'dana@x.test') */ });
it('ignores a target passed in the link', async () => { /* ?to=https://evil.test -> still the stored target */ });
it('goes home without recording when the signature is wrong or the email is gone', async () => { /* Location https://www.kidcode.org.il/ */ });
it('does not count a HEAD request', async () => {});
it('still redirects when recording fails', async () => {});
// unsubscribe
it('marks the campaign row when the link carries c', async () => { /* recordUnsubscribe(7, email) */ });
it('works as before without c, and when c is not a number', async () => {});
it('still shows the success page when the campaign mark fails', async () => {});
```

- [ ] **Step 2: Run them to verify they fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** Responses carry `Cache-Control: no-store`. The unsubscribe page's text and status codes stay exactly as they are.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat: count email clicks and unsubscribes"`

---

### Task 10: Resend webhook

**Files:**
- Create: `src/lib/email-campaigns/webhook-signature.ts`, `src/lib/email-campaigns/events.ts`, `src/app/api/webhooks/resend/route.ts`
- Test: `webhook-signature.test.ts`, `events.test.ts`, `src/app/api/webhooks/resend/route.test.ts`

**Interfaces:**
- Consumes: `unsubscribeEmailFromClub` (`src/lib/club-unsubscribe.ts`).
- Produces: `verifyWebhookSignature(input: { secret: string; id: string; timestamp: string; signatures: string; body: string; now: Date }): boolean`; `handleResendEvent(event: unknown): Promise<'bounce' | 'complaint' | 'ignored'>`.

- [ ] **Step 1: Confirm the format.** With Context7 (`/websites/resend`), confirm the webhook headers, the signed content, the secret format, and the payloads of `email.bounced` (where the bounce type and the tags are) and `email.complained`. Record the doc link in a comment. If it differs from Step 2's assumptions (Svix: headers `svix-id`, `svix-timestamp`, `svix-signature`; content `<id>.<timestamp>.<body>`; secret `whsec_<base64>`; signature list `v1,<base64>` separated by spaces; 5 minute tolerance), follow the docs.

- [ ] **Step 2: Write the failing tests**

```ts
// signature
it('accepts a body signed with the secret', () => {});
it('rejects a changed body, another secret, and a timestamp more than 5 minutes off', () => {});
it('accepts when any one of several signatures matches', () => {});
// events
it('stores a permanent bounce by its lowercased address and marks the campaign row', async () => { /* to: ['Dana@X.test'] */ });
it('marks the row by campaign tag and address when the Resend id is not stored yet', async () => {});
it('ignores a temporary bounce', async () => {});
it('treats a spam complaint as an unsubscribe, which also stops WhatsApp', async () => { /* club_members.unsubscribed_at set, wa_opt_outs has the phone */ });
it('ignores other event types and malformed payloads', async () => {});
// route
it('answers 401 to a bad signature and 200 to an event it ignores', async () => {});
it('answers 500 when storing fails, so Resend tries again', async () => {});
```

- [ ] **Step 3: Run them to verify they fail.** Expected: FAIL.
- [ ] **Step 4: Implement** with `node:crypto` only. The route reads the raw body text before parsing. `RESEND_WEBHOOK_SECRET` unset: answer 503 and log once.
- [ ] **Step 5: Run the tests.** Expected: PASS.
- [ ] **Step 6: Commit**: `git commit -m "feat: Resend webhook for bounces and complaints"`

---

### Task 11: Admin API: list, drafts, one email

**Files:**
- Create: `src/app/api/admin/emails/route.ts`, `attention/route.ts`, `drafts/route.ts`, `[id]/route.ts`, `[id]/copy/route.ts`; `src/lib/email-campaigns/admin-types.ts`
- Test: a `route.test.ts` next to each

**Interfaces:**
- Produces, `admin-types.ts`: `EmailsPayload { emails: EmailListRow[]; audiences: { all: number; nonBuyers: number }; dryRun: boolean; quiet: boolean; senderReady: boolean }`; `EmailPayload { email: EmailCampaign; results: EmailResults | null; problems: EmailProblem[] }`; `EmailAttention { stopped: boolean }`.
- Routes (every one checks `isAdmin()` first and answers `unauthorized()`):
  - `GET /api/admin/emails` → `EmailsPayload`.
  - `GET /api/admin/emails/attention` → `{ stopped }`, true when the open campaign is `paused`.
  - `POST /api/admin/emails/drafts`, multipart: `id`, `revision`, `editor` (`/^[\w-]{1,64}$/`), the `EmailContent` text fields, optional `image` file, optional `keepImage` (`1` keeps the stored one). Text over 4 times its `LIMITS` value is a 400. Image: JPEG or PNG by its first bytes (`readImage` from `src/lib/wa-marketing/images.ts`), at most 2 MB, stored with `put` under `email-images/` (public, random suffix). Answers `{ id, revision }`, or 409 `{ error }` when the draft was sent, deleted or changed on another screen. An image problem keeps the words and answers `{ id, revision, imageProblem }`.
  - `GET /api/admin/emails/[id]` → `EmailPayload` (results only once started); 404 when missing.
  - `DELETE /api/admin/emails/[id]` → 204, or 409 when it is not a draft.
  - `POST /api/admin/emails/[id]/copy` `{ editor }` → 201 `{ id }`.

- [ ] **Step 1: Write the failing tests**, in the style of `src/app/api/admin/members/route.test.ts` (mock `@/lib/admin-auth` and the store module): 401 when not admin for each route; the payload shapes above; a bad id is 400; the 409 cases; image too big and wrong type give `imageProblem` and keep the words; no address in any logged error.
- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/app/api/admin/emails`. Expected: FAIL.
- [ ] **Step 3: Implement**, following `src/app/api/admin/whatsapp/messages/drafts/route.ts` and `campaigns/route.ts`. Hebrew error texts in a `TEXT` object per route.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat: admin API for email drafts"`

---

### Task 12: Admin API: test send, start, stop, resume

**Files:**
- Create: `src/app/api/admin/emails/[id]/test/route.ts`, `[id]/send/route.ts`, `[id]/stop/route.ts`, `[id]/resume/route.ts`
- Test: a `route.test.ts` next to each

**Interfaces:**
- Consumes: `renderCampaignEmail`, `sendBatch`, `clickUrl`, `campaignUnsubscribeUrl`, `emailProblems`, `isSenderReady`, `markTested`, `startCampaign`, `whyNotStarted`, `stopCampaign`, `resumeCampaign`, `rateLimitAllows` (`src/lib/rate-limit.ts`, scope `email-test`, key the email id, limit 10, window 3600).
- Routes:
  - `POST [id]/test` `{ to: string; revision: number }`: refuses (409) a non-draft, a revision that is not current, content with problems (answers them), and a missing shop address (`SENDER_NOT_READY`); 429 past the limit; 400 for an address that is not one. Sends one email with `kind: 'test'`, the member's first name when `to` is a club member, and links for that address and this email. On `sent`, `markTested(id, revision)` and answer `{ sentAt }`; any other result is a 502 with a Hebrew text by kind.
  - `POST [id]/send` `{ audience: Audience; confirmedCount: number; revision: number; dryRun: boolean }`: refuses when `dryRun` differs from the server's (the mode changed, as WhatsApp does) and, for a real send, when the shop address is missing. 201 on start; otherwise 409 with `{ count }` or a Hebrew `{ error }` from `whyNotStarted`.
  - `POST [id]/stop` → `{ cancelled }`, 409 when not open. `POST [id]/resume` → 200, 409 when not paused.

- [ ] **Step 1: Write the failing tests**: each refusal above with its status; the test send's subject starts `בדיקה · פרסומת: `; the 11th test send in an hour is 429; a count change answers `{ count }`; a mode change is refused; 401 when not admin.
- [ ] **Step 2: Run them to verify they fail.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat: admin API to test, send and stop email campaigns"`

---

### Task 13: Admin: menu item and the list screen

**Files:**
- Modify: `src/lib/admin/path.ts` (add `EMAILS_PATH = '/admin/emails'`, `NEW_EMAIL_PATH`, `emailPath(id)`, `emailCheckPath(id)`, `emailSendPath(id)`, `isEmailsPath`; add `${EMAILS_PATH}/` to `FOCUSED_UNDER`), `src/components/admin/areas.ts` (fifth area `{ href: EMAILS_PATH, label: 'מיילים', icon: Mail }`), `src/components/admin/AdminMenu.tsx` (bottom bar `grid-cols-5`; mark `!` with meaning `שליחת המייל נעצרה` when `emailStopped`), `src/components/admin/AttentionProvider.tsx` (also loads `fetchEmailAttention`, exposes `emailStopped: boolean`)
- Create: `src/lib/admin/emails-api.ts`, `src/app/admin/emails/layout.tsx`, `src/app/admin/emails/page.tsx`, `src/components/admin/emails/EmailsScreen.tsx`, `EmailRow.tsx`
- Test: `src/app/admin/emails/list.test.tsx`; update `src/components/admin/AdminShell.test.tsx` and any test that counts menu items

**Interfaces:**
- Produces, `emails-api.ts` (client names differ from the server store's on purpose): `fetchEmails(): Promise<EmailsPayload>`, `fetchEmail(id): Promise<EmailPayload>`, `fetchEmailAttention(): Promise<EmailAttention>`, `postDraft(form: FormData)`, `removeDraft(id)`, `postCopy(id, editor)`, `postTest(id, body)`, `postSend(id, body)`, `postStop(id)`, `postResume(id)`. Each returns the parsed body or a `{ kind: 'refused'; text } | { kind: 'unclear' }` outcome, using `request` and `SignedOutError` from `src/lib/admin/api.ts` as `whatsapp-api.ts` does.

- [ ] **Step 1: Write the failing tests**: the menu shows five items with `מיילים` linking to `/admin/emails`, and `!` when the email attention says stopped; the list shows "מייל חדש" linking to `/admin/emails/new`, the line `841 חברי מועדון יקבלו מייל` built from `audiences.all`, and the sections נשלח עכשיו (progress `handled` of `total`), טיוטות, כבר נשלחו with sent and click counts; a paused row shows its note and a "להמשיך" button that calls `postResume`; nothing breaks when the list fails to load (the existing `LoadNotice`).
- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/app/admin/emails src/components/admin`. Expected: FAIL.
- [ ] **Step 3: Implement**, copy and layout from `AdminEmails.html` in the mockups folder; reuse `PageHeader`, `LoadNotice`, `useLoaded`, and the row look of `src/components/admin/whatsapp/Row.tsx`.
- [ ] **Step 4: Run the tests and a 320 px check.** Run the tests; then in the browser at 320 px wide the five menu labels fit without wrapping.
- [ ] **Step 5: Commit**: `git commit -m "feat: emails area in the admin"`

---

### Task 14: Admin: the writing screen

**Files:**
- Create: `src/app/admin/emails/new/page.tsx`, `src/app/admin/emails/[id]/page.tsx` (shows the editor for a draft, the result screen of Task 15 otherwise), `src/components/admin/emails/EmailEditor.tsx`, `useEmailDraft.ts`, `EmailPreview.tsx`, `EmailSteps.tsx`
- Test: `src/app/admin/emails/editor.test.tsx`

**Interfaces:**
- Consumes: `postDraft`, `removeDraft`, `renderCampaignEmail` with placeholder links `#`, `NAME_TOKEN`, `LIMITS`, `emailProblems`, `readyPicture` and `PICTURE_TYPES` from `src/components/admin/whatsapp/editor/picture.ts`, `SaveLine`, `ViewSwitch`, `UnsavedProvider`.
- Produces: `EmailSteps({ at }: { at: 1 | 2 | 3 })` with the labels כתיבה, בדיקה אצלי, שליחה.

- [ ] **Step 1: Write the failing tests**: the fields of the mockup with their labels; the locked `פרסומת:` chip before the subject; "להוסיף שם פרטי" inserts `«שם פרטי»` at the cursor; the label counter stops at 25; a change saves after a pause (1.5 s, fake timers) and the line says it was kept; a second tab's newer save turns the screen read-only with the gone message; "איך זה ייראה" shows an iframe whose `srcdoc` contains the rendered subject and footer and whose `sandbox` attribute is empty; "להמשיך לבדיקה" is disabled while `emailProblems` finds anything and lists the problems; it leads to `/admin/emails/<id>/check`; "למחוק טיוטה" asks first and deletes.
- [ ] **Step 2: Run them to verify they fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** `useEmailDraft` follows `src/components/admin/whatsapp/editor/useDraft.ts` (save after 1.5 s, on leaving, the `editor` id from `crypto.randomUUID()`), against the email API. Copy and layout from `AdminEmailEditor.html`. The button target is a `select` of the shop's pages (home, each product and bundle page that exists in `src/app`) plus "קישור אחר..." which shows a URL field.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat: write campaign emails in the admin"`

---

### Task 15: Admin: check, send and result screens

**Files:**
- Create: `src/app/admin/emails/[id]/check/page.tsx`, `src/app/admin/emails/[id]/send/page.tsx`, `src/components/admin/emails/CheckScreen.tsx`, `SendScreen.tsx`, `ResultScreen.tsx`
- Test: `src/app/admin/emails/check.test.tsx`, `send.test.tsx`, `result.test.tsx`

**Interfaces:**
- Consumes: `postTest`, `postSend`, `postStop`, `postResume`, `postCopy`, `EmailSteps`, `EmailPreview`, `ConfirmStep` (`src/components/admin/ConfirmStep.tsx`).

- [ ] **Step 1: Write the failing tests**
  - Check: the address field, "לשלוח אליי", the green status line with the time and the spam hint after a send, a refusal's text shown in place; "נראה טוב, להמשיך לשליחה" is enabled only when `testedRevision === revision`; the inbox line shows `פרסומת: <subject>` and the preheader.
  - Send: both audiences with their counts and the first checked; the dl rows מתי and כמה זמן (minutes = ceil(count / batch size), at least 1, shown as "בערך N דקות"); the send button stays disabled until the typed number equals the count; a `{ count }` refusal updates the number and clears the typed one; a dry run shows the practice wording from `PracticeBar`; success leads to `/admin/emails/<id>`.
  - Result: while sending, the progress and "לעצור את השליחה" behind a confirm; when paused, the note and "להמשיך"; the dl rows הגיע, לחצו על הכפתור (with "N מכל 100 שקיבלו", rounded), לא הגיע, הסירו את עצמם; "להעתיק למייל חדש" opens the new draft.
- [ ] **Step 2: Run them to verify they fail.** Expected: FAIL.
- [ ] **Step 3: Implement**, copy and layout from `AdminEmailCheck.html`, `AdminEmailSend.html`, `AdminEmailResult.html`. The result screen reloads every 10 seconds while sending.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat: test, send and results screens for campaign emails"`

---

### Task 16: Earlier bounces, one refusal, final checks

**Files:**
- Create: `scripts/load-email-bounces.mjs`
- Modify: `src/lib/wa-marketing/one-refusal.test.ts`
- Test: `scripts/load-email-bounces.test.ts`

- [ ] **Step 1: Pick the source.** With Context7 (`/websites/resend`), check whether the API can list sent emails with their last event or list suppressed addresses. If it can, the script pages through it with `RESEND_API_KEY`; if not, it reads a CSV export from the dashboard (path as its only argument, one address per row, header ignored). Write which one in the script's header comment.
- [ ] **Step 2: Write the failing tests**: the parsing part (exported pure function) lowercases and trims, drops lines without `@`, and removes duplicates; the one-refusal file gains two cases: a WhatsApp "הסר" for a number joined with an email removes that member from `countAudiences()`, and an email unsubscribe skips their queued campaign row at the next claim.
- [ ] **Step 3: Run them to verify they fail.** Expected: FAIL.
- [ ] **Step 4: Implement.** The script inserts with `source = 'backfill'`, `ON CONFLICT DO NOTHING`, and prints counts only, never addresses.
- [ ] **Step 5: Run everything.** Run: `npx vitest run && npx tsc --noEmit && npm run lint && npm run build`. Expected: all pass, no type or lint errors.
- [ ] **Step 6: Commit**: `git commit -m "feat: load earlier bounces; one refusal covers campaign email"`
