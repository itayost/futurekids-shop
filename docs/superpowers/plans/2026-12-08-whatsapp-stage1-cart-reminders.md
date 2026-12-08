# WhatsApp Stage 1 (shared base and cart reminders) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send up to three WhatsApp reminders to people who submitted checkout, kept the reminder box ticked and did not pay, never to anyone who paid or opted out, with "הסר" replies honoured on WhatsApp and email.

**Architecture:** Everything lives in the KidCode Next.js app. Pure modules under `src/lib/whatsapp/` (sending, phone, opt-out text, webhook parsing) and `src/lib/cart-sequence/` (timing, intake, run loop, restore) sit behind small repository interfaces, so their tests run against fakes; the SQL lives in one repository file per area. A per-minute cron sends due steps, a Meta webhook records opt-outs, and checkout, payment and the admin status change feed the sequences.

**Tech Stack:** Next.js 16.0.10 (App Router, `params` are Promises), React 19.2, Neon Postgres via `sql` from `@/lib/db` (HTTP: one statement per call, no transactions), Vitest 4 (jsdom and React Testing Library available via `// @vitest-environment jsdom`), Meta WhatsApp Cloud API Graph `v23.0`.

**Spec:** `docs/superpowers/specs/2026-12-08-whatsapp-automation-design.md`. This plan covers the spec's Stage 1 (steps 1 to 5). Stage 2 (popup phone, editor, campaigns) gets its own plan once Stage 1 is live.

## Global Constraints

- `$REF` means the private reference project. Its path is given to the implementer by the controller and must never appear in this repository: no client names, paths or identifiers from it in code, comments, commits or PRs. This repository is public.
- No secrets in code, logs, commits or test fixtures. Env var names only.
- Never log a full phone number or email. Use `maskPhone()` (Task 3) for phones.
- No test may touch a real database or Meta. `.env.local` points at the production database. Tests mock `@/lib/db` (pattern: `src/app/api/checkout/route.test.ts`) or inject fake repositories.
- Scripts that change tables or call Meta are run by a human, once, deliberately. The implementer writes them and does not run them.
- Phones are stored in E.164 (`+9725XXXXXXXX`). Only Israeli mobiles (05X) get WhatsApp.
- WhatsApp never fails checkout, payment, or unsubscribe. Every WhatsApp call from those routes is wrapped and logged.
- Quiet hours for WhatsApp: 21:00 to 08:00 Israel time every day, plus the existing Shabbat window (Friday 16:00 to Saturday 21:30). Applies to every message the shop starts, not to the opt-out confirmation.
- Timing: step 1 at 15 minutes after the order's `created_at`, step 2 45 minutes after step 1 was sent, step 3 2 hours after step 2. Expiry 48 hours after `created_at`. Retry every 5 minutes, at most 3 attempts. 24-hour per-phone cooldown.
- `WHATSAPP_DRY_RUN` defaults to dry run: only the exact value `false` sends to Meta.
- Hebrew UI, `dir="rtl"`, matching the existing admin style (`src/app/admin/members/page.tsx`).
- No emojis in code, comments or docs. Commit messages use `<type>: <description>` and carry no attribution lines.

## Review Focus

1. **A buyer's phone typed differently.** Paid with phone `050-123-4567` on an order, sequence holds `+972501234567`: the run must treat them as the same person and stop. Test in Task 8.
2. **Checkout submitted twice** (back button, card declined, new attempt). One active sequence per phone, the same restore token, the newest items, no duplicate step. Test in Task 7.
3. **A restore link for a cart whose products were delisted, or a token that is unknown or older than 7 days.** No crash, the visitor lands on `/checkout` with whatever cart they had. Test in Task 11.
4. **WhatsApp not configured** (env vars missing in an environment). Checkout and payment work, the cron answers 200 and sends nothing, the webhook answers 503. Tests in Tasks 6, 8 and 9.
5. **Webhook noise:** status-only callbacks, images and stickers, events for another phone number id, and repeated deliveries. All answered 200, none recorded as opt-outs, each message handled once. Test in Task 6.

---

### Task 1: Meta connection check script (human-run)

**Files:**
- Create: `scripts/wa-check.mjs`

**Interfaces:**
- Produces: a CLI used in Task 15. `node --env-file=.env.local scripts/wa-check.mjs info` prints the phone number's `display_phone_number`, `verified_name`, `quality_rating`, `messaging_limit_tier`, `platform_type`, `status`, and the WABA's `subscribed_apps`. `... send <phone> <template> [lang]` sends one template with no parameters and prints the returned message id. `... subscribe <callbackUrl>` sets the per-account webhook override (`POST /{WABA_ID}/subscribed_apps` with `override_callback_uri` and `verify_token`; confirm the parameter names against Meta's current webhook-override docs before running).

- [ ] **Step 1: Write `scripts/wa-check.mjs`**

Plain Node, `fetch` only, reads `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_VERIFY_TOKEN` from `process.env`, exits with a message naming any missing variable. Never prints the token. Prints Graph error `code` and `message` on failure. A header comment gives the three commands and says it is run by hand.

- [ ] **Step 2: Syntax check**

Run: `node --check scripts/wa-check.mjs`
Expected: no output, exit 0.

- [ ] **Step 3: Human steps (not the implementer's)**

Recorded here so the controller can hand them over: the client connects the support line through the developer's existing connect page (coexistence QR from her WhatsApp Business app); the developer issues a system-user token from the partner business with the new WABA assigned; the env vars from the spec go into `.env.local` and Vercel; `info` and `send <developer phone> hello_world en_US` (or any approved template) succeed. Write the `messaging_limit_tier` and verification state into the PR description.

- [ ] **Step 4: Commit**

```bash
git add scripts/wa-check.mjs
git commit -m "chore: add WhatsApp account check script"
```

---

### Task 2: Tables script

**Files:**
- Create: `scripts/create-whatsapp-tables.mjs`

**Interfaces:**
- Produces: the tables every later task queries. Idempotent, same style as `scripts/create-member-carts-table.mjs`.

- [ ] **Step 1: Write the script with exactly this schema**

```sql
ALTER TABLE orders ADD COLUMN IF NOT EXISTS wa_reminder_consent boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS wa_opt_outs (
  phone        text PRIMARY KEY,
  reason       text NOT NULL,            -- 'reply' | 'button' | 'email-unsubscribe'
  raw_message  text NOT NULL DEFAULT '',
  opted_out_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wa_inbound_messages (
  wamid        text PRIMARY KEY,
  phone        text NOT NULL,
  message_type text NOT NULL DEFAULT '',
  received_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wa_cart_sequences (
  id            bigserial PRIMARY KEY,
  order_id      text NOT NULL,
  phone         text NOT NULL,
  email         text NOT NULL,
  first_name    text NOT NULL DEFAULT '',
  items         jsonb NOT NULL,
  restore_token text NOT NULL UNIQUE,
  consent_text  text NOT NULL,
  status        text NOT NULL CHECK (status IN
                  ('active','converted','opted_out','cancelled','expired','done','failed')),
  note          text NOT NULL DEFAULT '',
  next_step     int NOT NULL DEFAULT 1,
  next_due_at   timestamptz,
  claimed_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  converted_at  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS wa_cart_sequences_one_active_per_phone
  ON wa_cart_sequences (phone) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS wa_cart_sequences_due
  ON wa_cart_sequences (next_due_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS wa_cart_sequences_order ON wa_cart_sequences (order_id);
CREATE INDEX IF NOT EXISTS wa_cart_sequences_email ON wa_cart_sequences (LOWER(email));

CREATE TABLE IF NOT EXISTS wa_cart_sequence_messages (
  sequence_id         bigint NOT NULL REFERENCES wa_cart_sequences (id) ON DELETE CASCADE,
  step                int NOT NULL,
  status              text NOT NULL CHECK (status IN ('pending','sent','dry_run','failed')),
  whatsapp_message_id text,
  attempts            int NOT NULL DEFAULT 0,
  last_error          text NOT NULL DEFAULT '',
  sent_at             timestamptz,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sequence_id, step)
);
```

`cancelled` is added to the spec's status list for the admin's CANCELLED action (Task 10).

- [ ] **Step 2: Syntax check**

Run: `node --check scripts/create-whatsapp-tables.mjs`
Expected: exit 0. The script itself is run by a human with the user's go-ahead, before Task 15.

- [ ] **Step 3: Commit**

```bash
git add scripts/create-whatsapp-tables.mjs
git commit -m "chore: add WhatsApp tables script"
```

---

### Task 3: Phone, template parameter, config and the WhatsApp client

**Files:**
- Create: `src/lib/whatsapp/phone.ts`, `src/lib/whatsapp/phone.test.ts`
- Create: `src/lib/whatsapp/client.ts`, `src/lib/whatsapp/client.test.ts`
- Create: `src/lib/whatsapp/config.ts`, `src/lib/whatsapp/config.test.ts`
- Port from: `$REF/src/lib/phone.ts`, `$REF/src/lib/whatsapp/client.ts`, `$REF/src/lib/whatsapp/template.ts` and their tests

**Interfaces:**
- Produces:
  - `type PhoneResult = { ok: true; e164: string } | { ok: false; reason: string }`
  - `normalizeIsraeliMobile(raw: string | null | undefined): PhoneResult` (port as is; reasons never contain the number)
  - `maskPhone(e164: string): string` returns the first 6 characters, `***`, the last 3 (`+972501234567` gives `+97250***567`)
  - `phoneMatchKeys(e164: string): string[]` returns the digit-only forms an `orders.phone` may take: `['972501234567', '0501234567']`
  - `sanitizeTemplateParameter(value: string): string` (port, lives in `client.ts`)
  - `interface TemplateSendInput { to: string; templateName: string; language: string; bodyParameters: string[]; urlButtonSuffix?: string }`
  - `class WhatsAppClient { constructor(o: { phoneNumberId: string; accessToken: string; fetchImpl?: typeof fetch }); sendTemplate(i: TemplateSendInput): Promise<string>; sendText(i: { to: string; body: string }): Promise<string> }`, both resolving to the WhatsApp message id and throwing `WhatsAppSendError { code: number | null }` on a Graph error
  - `interface WhatsAppConfig { phoneNumberId: string; accessToken: string; appSecret: string; verifyToken: string; cartTemplates: string[]; dryRun: boolean }`
  - `loadWhatsAppConfig(env?: Record<string, string | undefined>): WhatsAppConfig | null`

- [ ] **Step 1: Write the failing tests**

Port the reference tests for phone normalisation, parameter sanitising, and template sends. Add:

```ts
it('masks all but the prefix and the last three digits', () => {
  expect(maskPhone('+972501234567')).toBe('+97250***567');
});
it('gives both digit forms an order phone may be stored in', () => {
  expect(phoneMatchKeys('+972501234567')).toEqual(['972501234567', '0501234567']);
});
it('adds the URL button suffix as button 0', async () => {
  // fetchImpl captures the body
  await client.sendTemplate({ to: '+972501234567', templateName: 't', language: 'he',
    bodyParameters: ['דנה'], urlButtonSuffix: 'tok123' });
  expect(sentBody.template.components).toContainEqual(
    { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'tok123' }] });
});
it('is null when step 1 template or a credential is missing', () => {
  expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_CART_TEMPLATE_STEP1: undefined })).toBeNull();
  expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_APP_SECRET: '' })).toBeNull();
});
it('stops the template list at the first missing step', () => {
  expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_CART_TEMPLATE_STEP2: undefined })!.cartTemplates)
    .toEqual(['step1']);
});
it('is a dry run unless WHATSAPP_DRY_RUN is exactly "false"', () => {
  expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_DRY_RUN: undefined })!.dryRun).toBe(true);
  expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_DRY_RUN: 'FALSE' })!.dryRun).toBe(true);
  expect(loadWhatsAppConfig({ ...FULL_ENV, WHATSAPP_DRY_RUN: 'false' })!.dryRun).toBe(false);
});
```

Env names: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_CART_TEMPLATE_STEP1..3`, `WHATSAPP_DRY_RUN`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/whatsapp`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the three modules**

Port the reference code; drop the arrival-specific send. Template language stays a parameter. The URL button component is appended after the body component only when `urlButtonSuffix` is set.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run src/lib/whatsapp && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/whatsapp
git commit -m "feat: WhatsApp sender, phone normalisation and config"
```

---

### Task 4: WhatsApp quiet hours

**Files:**
- Modify: `src/lib/quiet-hours.ts`, `src/lib/quiet-hours.test.ts`

**Interfaces:**
- Consumes: the existing `isQuietHours(date)` (email Shabbat window, unchanged).
- Produces: `isWhatsAppQuietHours(date: Date): boolean`

- [ ] **Step 1: Write the failing tests**

```ts
it.each([
  ['2026-12-08T20:59:00+02:00', false], // Tuesday evening
  ['2026-12-08T21:00:00+02:00', true],
  ['2026-12-09T07:59:00+02:00', true],
  ['2026-12-09T08:00:00+02:00', false],
  ['2026-12-11T16:00:00+02:00', true],  // Friday, Shabbat window
  ['2026-12-12T21:29:00+02:00', true],  // Saturday night, both windows
  ['2026-07-14T21:30:00+03:00', true],  // summer time
])('isWhatsAppQuietHours(%s) is %s', (iso, expected) => {
  expect(isWhatsAppQuietHours(new Date(iso))).toBe(expected);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/quiet-hours.test.ts`
Expected: FAIL, `isWhatsAppQuietHours` is not exported.

- [ ] **Step 3: Implement `isWhatsAppQuietHours`**

Reuse the module's existing Jerusalem formatter: quiet when `isQuietHours(date)` or Israel minutes are `>= 21 * 60` or `< 8 * 60`. Update the file's header comment to describe both functions.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run src/lib/quiet-hours.test.ts`
Expected: PASS, old tests included.

- [ ] **Step 5: Commit**

```bash
git add src/lib/quiet-hours.ts src/lib/quiet-hours.test.ts
git commit -m "feat: WhatsApp quiet hours with a night window"
```

---

### Task 5: Webhook parsing, signature and opt-out text

**Files:**
- Create: `src/lib/whatsapp/meta-payload.ts`, `src/lib/whatsapp/meta-payload.test.ts`
- Create: `src/lib/whatsapp/signature.ts`, `src/lib/whatsapp/signature.test.ts`
- Create: `src/lib/whatsapp/opt-out-text.ts`, `src/lib/whatsapp/opt-out-text.test.ts`
- Port from: `$REF/src/lib/inbound/meta-payload.ts`, `signature.ts`, `opt-out.ts` and their tests

**Interfaces:**
- Produces:
  - `interface InboundMessage { wamid: string; from: string; phoneNumberId: string; text: string; messageType: string }`
  - `parseMetaWebhook(body: unknown): InboundMessage[]`: one entry per message across all entries and changes; `phoneNumberId` from `value.metadata.phone_number_id`; `text` from `text.body`, else `button.text`, else `interactive.button_reply.title`, else `''`; `statuses` are ignored; malformed parts are skipped, never thrown
  - `verifyMetaSignature(rawBody: string, header: string | null | undefined, appSecret: string): boolean` (HMAC-SHA256, `sha256=` prefix, timing-safe compare)
  - `isOptOutMessage(text: string): boolean` (port as is, with its phrase list)
  - `OPT_OUT_BUTTON_LABEL = 'הסרה מרשימה'`, which `isOptOutMessage` must accept

- [ ] **Step 1: Write the failing tests**

Port the reference tests. KidCode has no zod, so the parser validates by hand; the ported tests pin the same behaviour. Add:

```ts
it('carries the receiving phone number id', () => {
  expect(parseMetaWebhook(textPayload({ phoneNumberId: '111', body: 'הסר' }))[0].phoneNumberId).toBe('111');
});
it('returns nothing for a status-only callback', () => {
  expect(parseMetaWebhook(statusPayload())).toEqual([]);
});
it('keeps an image message with empty text', () => {
  expect(parseMetaWebhook(imagePayload())[0]).toMatchObject({ messageType: 'image', text: '' });
});
it('treats the opt-out button label as an opt-out', () => {
  expect(isOptOutMessage(OPT_OUT_BUTTON_LABEL)).toBe(true);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/whatsapp`
Expected: the new files FAIL, modules not found.

- [ ] **Step 3: Implement the three modules**

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run src/lib/whatsapp && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/whatsapp
git commit -m "feat: parse and verify WhatsApp webhooks, detect opt-outs"
```

---

### Task 6: Opt-out handling and the webhook route

**Files:**
- Create: `src/lib/club-unsubscribe.ts`, `src/lib/club-unsubscribe.test.ts`
- Modify: `src/app/api/club/unsubscribe/route.ts` (use `unsubscribeEmailFromClub`)
- Create: `src/lib/whatsapp/inbound.ts`, `src/lib/whatsapp/inbound.test.ts`
- Create: `src/lib/whatsapp/opt-out-store.ts` (Postgres)
- Create: `src/app/api/webhooks/whatsapp/route.ts`, `route.test.ts`
- Port from: `$REF/src/lib/inbound/handle-message.ts` and its test

**Interfaces:**
- Consumes: Task 3 (`normalizeIsraeliMobile`, `maskPhone`, `WhatsAppClient.sendText`, `loadWhatsAppConfig`), Task 5 (all).
- Produces:
  - `unsubscribeEmailFromClub(email: string): Promise<void>`: the two statements the unsubscribe route runs today (upsert `club_members.unsubscribed_at = NOW()`, delete `member_carts`), moved here unchanged
  - `OPT_OUT_CONFIRMATION = 'הוסרת מרשימת התפוצה של KidCode ולא יישלחו אליך יותר הודעות. אפשר להצטרף מחדש בכל עת דרך האתר.'`
  - `type InboundOutcome = 'other-number' | 'duplicate' | 'unparseable-phone' | 'opted-out' | 'recorded'`
  - `interface InboundDeps { ownPhoneNumberId: string; recordInbound(wamid: string, phone: string, messageType: string): Promise<boolean>; recordOptOut(phone: string, reason: 'reply' | 'button', rawMessage: string): Promise<boolean>; cancelSequencesForPhone(phone: string): Promise<number>; emailsForPhone(phone: string): Promise<string[]>; unsubscribeEmail(email: string): Promise<void>; sendConfirmation(to: string): Promise<void>; logger?: Pick<Console, 'info' | 'warn' | 'error'> }`
  - `handleInboundMessage(message: InboundMessage, deps: InboundDeps): Promise<InboundOutcome>`
  - `opt-out-store.ts` exports `isOptedOut(phone: string): Promise<boolean>` and a `postgresInboundDeps(config: WhatsAppConfig, client: WhatsAppClient): InboundDeps`. `emailsForPhone` reads `wa_cart_sequences` (Stage 2 adds `wa_subscribers`). `cancelSequencesForPhone` sets active sequences to `opted_out`.

- [ ] **Step 1: Write the failing tests**

`inbound.test.ts` (fake deps):

```ts
it('ignores a message sent to another number', async () => {
  expect(await handleInboundMessage(msg({ phoneNumberId: 'other' }), deps)).toBe('other-number');
  expect(deps.recordInbound).not.toHaveBeenCalled();
});
it('handles a repeated delivery once', async () => {
  deps.recordInbound.mockResolvedValueOnce(false);
  expect(await handleInboundMessage(msg({ text: 'הסר' }), deps)).toBe('duplicate');
  expect(deps.recordOptOut).not.toHaveBeenCalled();
});
it('on "הסר": records the opt-out, stops sequences, unsubscribes the email, confirms', async () => {
  deps.emailsForPhone.mockResolvedValue(['dana@example.test']);
  expect(await handleInboundMessage(msg({ text: 'הסר' }), deps)).toBe('opted-out');
  expect(deps.recordOptOut).toHaveBeenCalledWith('+972501234567', 'reply', 'הסר');
  expect(deps.cancelSequencesForPhone).toHaveBeenCalledWith('+972501234567');
  expect(deps.unsubscribeEmail).toHaveBeenCalledWith('dana@example.test');
  expect(deps.sendConfirmation).toHaveBeenCalledWith('+972501234567');
});
it('records a button tap with reason "button"', async () => { /* messageType 'button', text OPT_OUT_BUTTON_LABEL */ });
it('keeps the opt-out when the confirmation fails', async () => {
  deps.sendConfirmation.mockRejectedValue(new Error('131047'));
  expect(await handleInboundMessage(msg({ text: 'הסר' }), deps)).toBe('opted-out');
});
it('stores nothing but the id for an ordinary support message', async () => {
  expect(await handleInboundMessage(msg({ text: 'מתי מגיע המשלוח?' }), deps)).toBe('recorded');
  expect(deps.recordOptOut).not.toHaveBeenCalled();
});
it('never logs the full phone', async () => { /* every logger arg excludes '501234567' */ });
```

`route.test.ts` (mock `@/lib/db`, stub env, stub fetch):

```ts
it('GET echoes the challenge for the right verify token, 403 otherwise', ...);
it('POST rejects a bad signature with 403', ...);
it('POST answers 200 for status callbacks, images, and another number, recording no opt-out', ...);
it('answers 503 when WhatsApp is not configured', ...);
```

`club-unsubscribe.test.ts`: the two statements run with the lowercased email, in order.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/whatsapp/inbound.test.ts src/lib/club-unsubscribe.test.ts src/app/api/webhooks/whatsapp`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

The route reads the raw body with `await request.text()` before any JSON parse, verifies, then handles each message in turn, catching and logging per message, and always answers 200 once the signature is good (Meta retries anything else). `recordInbound` is `INSERT ... ON CONFLICT (wamid) DO NOTHING RETURNING wamid`. The opt-out is written before anything else that can fail. The confirmation goes out at once, also during quiet hours (spec: it answers the customer). In dry run, `sendConfirmation` logs the masked phone and sends nothing, so nothing at all reaches Meta until go-live.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run && npx tsc --noEmit`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/club-unsubscribe.ts src/lib/club-unsubscribe.test.ts src/app/api/club/unsubscribe/route.ts src/lib/whatsapp src/app/api/webhooks/whatsapp
git commit -m "feat: WhatsApp webhook records opt-outs across WhatsApp and email"
```

---

### Task 7: Cart sequence store, timing and intake

**Files:**
- Create: `src/lib/cart-sequence/store.ts` (types only)
- Create: `src/lib/cart-sequence/steps.ts`, `steps.test.ts`
- Create: `src/lib/cart-sequence/intake.ts`, `intake.test.ts`
- Create: `src/lib/cart-sequence/repository.ts` (Postgres)
- Create: `src/lib/whatsapp/consent-text.ts`
- Port from: `$REF/src/lib/cart-sequence/{store,steps,intake}.ts`, `$REF/src/lib/db/cart-sequence-repository.ts` and tests

**Interfaces:**
- Consumes: Task 3 (`normalizeIsraeliMobile`, `phoneMatchKeys`).
- Produces:
  - `CHECKOUT_CONSENT_TEXT = 'שלחו לי תזכורת בוואטסאפ אם לא אסיים את ההזמנה'`
  - `type SequenceStatus = 'active' | 'converted' | 'opted_out' | 'cancelled' | 'expired' | 'done' | 'failed'`
  - `interface SequenceItem { productId: string; quantity: number }`
  - `interface DueSequence { id: number; orderId: string; phone: string; email: string; firstName: string; restoreToken: string; createdAt: Date; step: number }`
  - `type StepClaim = { kind: 'claimed'; attempts: number } | { kind: 'done' } | { kind: 'in-flight' } | { kind: 'inactive' }` (same meaning as the reference)
  - `interface CartSequenceRepository { insert(s: NewSequence): Promise<number | null>; activeIdForPhone(phone: string): Promise<number | null>; refresh(id: number, r: { orderId: string; email: string; firstName: string; items: SequenceItem[] }): Promise<void>; startedWithinCooldown(phone: string, now: Date): Promise<boolean>; claimDue(limit: number, now: Date): Promise<DueSequence[]>; claimStep(id: number, step: number): Promise<StepClaim>; markStepSent(id: number, step: number, messageId: string, status: 'sent' | 'dry_run'): Promise<void>; markStepFailed(id: number, step: number, note: string): Promise<void>; advance(id: number, nextStep: number, nextDueAt: Date): Promise<void>; finish(id: number, status: SequenceStatus, note: string): Promise<void>; retryAt(id: number, dueAt: Date): Promise<void>; release(id: number): Promise<void>; hasPaidOrderSince(email: string, phoneKeys: string[], since: Date): Promise<boolean> }`
  - `NewSequence = { orderId; phone; email; firstName; items: SequenceItem[]; restoreToken; consentText; createdAt: Date; nextDueAt: Date }`
  - `steps.ts`: `FIRST_STEP_DELAY_MS = 15 * MINUTE`, `EXPIRY_MS = 48 * HOUR`, `RETRY_DELAY_MS = 5 * MINUTE`, `MAX_ATTEMPTS = 3`, `COOLDOWN_HOURS = 24`, `RESTORE_TTL_MS = 7 * DAY`, `firstDueAt(createdAt: Date): Date`, `gapBeforeStep(step: number): number` (2 gives 45 minutes, 3 gives 2 hours), `newRestoreToken(): string` (`randomBytes(16).toString('base64url')`)
  - `type IntakeOutcome = 'no-consent' | 'invalid-phone' | 'started' | 'refreshed' | 'cooldown'`
  - `startCartSequence(input: { orderId: string; rawPhone: string; email: string; firstName: string; items: SequenceItem[]; consent: boolean; createdAt: Date }, deps: { repository: CartSequenceRepository; newToken?: () => string }): Promise<IntakeOutcome>`
  - `postgresCartSequenceRepository: CartSequenceRepository`

- [ ] **Step 1: Write the failing tests**

`steps.test.ts`: port, plus `gapBeforeStep(2) === 45 * 60_000`, `gapBeforeStep(3) === 2 * 3_600_000`, and two `newRestoreToken()` calls differ and match `/^[A-Za-z0-9_-]{22}$/`.

`intake.test.ts` (in-memory fake repository):

```ts
it('does nothing without consent', async () => {
  expect(await startCartSequence({ ...input, consent: false }, deps)).toBe('no-consent');
});
it('does nothing for a landline', async () => {
  expect(await startCartSequence({ ...input, rawPhone: '03-5551234' }, deps)).toBe('invalid-phone');
});
it('starts with step 1 due 15 minutes after the order', async () => {
  expect(await startCartSequence(input, deps)).toBe('started');
  expect(fake.rows[0]).toMatchObject({ phone: '+972501234567', consentText: CHECKOUT_CONSENT_TEXT,
    nextDueAt: new Date(input.createdAt.getTime() + 15 * 60_000) });
});
it('a second checkout refreshes the active sequence and keeps its token', async () => {
  await startCartSequence(input, deps);
  const token = fake.rows[0].restoreToken;
  expect(await startCartSequence({ ...input, orderId: 'order-2', items: [{ productId: 'ai-book', quantity: 2 }] }, deps))
    .toBe('refreshed');
  expect(fake.rows).toHaveLength(1);
  expect(fake.rows[0]).toMatchObject({ orderId: 'order-2', restoreToken: token });
});
it('respects the 24 hour cooldown once the last sequence has finished', async () => { ... 'cooldown' });
it('a lost insert race refreshes the winner instead', async () => { /* insert returns null */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/cart-sequence`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement `steps.ts`, `intake.ts`, `consent-text.ts`, then `repository.ts`**

`insert` writes `created_at` = `NewSequence.createdAt`, which is the order's own `created_at` (passed in by Task 9), never `now()`: the paid check in Task 8 uses `orders.created_at >= sequence.created_at`, so this is what lets it see the sequence's own order once it is paid. A refresh keeps the first `created_at`.

The repository ports the reference SQL, one statement per method. `claimDue` is a single `UPDATE ... SET claimed_at = now WHERE id IN (SELECT ... WHERE status = 'active' AND next_due_at <= now AND (claimed_at IS NULL OR claimed_at < now - interval '10 minutes') ORDER BY next_due_at LIMIT n FOR UPDATE SKIP LOCKED) RETURNING ...`. `claimStep` re-checks `status = 'active'` in the same statement. `hasPaidOrderSince` is one `EXISTS` over `orders` with `status IN ('PAID','SHIPPED','DELIVERED') AND created_at >= since AND (LOWER(email) = LOWER($email) OR regexp_replace(phone, '\D', '', 'g') = ANY($phoneKeys))`. The repository has no unit test of its own; its SQL is exercised in Task 15's dry run.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run src/lib/cart-sequence && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cart-sequence src/lib/whatsapp/consent-text.ts
git commit -m "feat: cart reminder sequences with one active series per phone"
```

---

### Task 8: The send loop and its cron

**Files:**
- Create: `src/lib/cart-sequence/run.ts`, `run.test.ts`
- Create: `src/app/api/cron/wa-cart-sequences/route.ts`, `route.test.ts`
- Modify: `vercel.json`
- Port from: `$REF/src/lib/cart-sequence/run.ts` and its test

**Interfaces:**
- Consumes: Task 3 (`WhatsAppClient`, `sanitizeTemplateParameter`, `phoneMatchKeys`, `maskPhone`, `loadWhatsAppConfig`), Task 4 (`isWhatsAppQuietHours`), Task 6 (`isOptedOut`), Task 7 (repository, steps).
- Produces:
  - `interface RunSummary { quiet: boolean; claimed: number; sent: number; dryRun: number; stopped: number; failed: number; expired: number }`
  - `runCartSequences(deps: { repository: CartSequenceRepository; isOptedOut(phone: string): Promise<boolean>; whatsapp: Pick<WhatsAppClient, 'sendTemplate'>; templates: string[]; dryRun: boolean; now?: () => Date; batchSize?: number; logger?: Pick<Console, 'info' | 'warn' | 'error'> }): Promise<RunSummary>`
  - `GET /api/cron/wa-cart-sequences`, guarded by `Authorization: Bearer ${CRON_SECRET}` like `src/app/api/cron/cart-reminders/route.ts`

- [ ] **Step 1: Write the failing tests**

Port the reference run tests (mid-tick race, unknown outcome, retry, expiry). Add, with a fake repository and a fixed clock at Tuesday 2026-12-08 12:00 Israel time:

```ts
it('sends nothing and claims nothing in quiet hours', async () => {
  const summary = await runCartSequences({ ...deps, now: () => new Date('2026-12-08T22:00:00+02:00') });
  expect(summary.quiet).toBe(true);
  expect(fake.claimDue).not.toHaveBeenCalled();
});
it('stops a buyer whose paid order has the phone typed differently', async () => {
  fake.paidPhones = ['0501234567']; // orders.phone was '050-123-4567'
  await runCartSequences(deps);
  expect(fake.finished).toContainEqual([1, 'converted', expect.any(String)]);
  expect(whatsapp.sendTemplate).not.toHaveBeenCalled();
});
it('stops a buyer who paid with the same email on another order', ...);
it('asks about paid orders from the sequence start, which is the order time', async () => {
  await runCartSequences(deps);
  expect(fake.hasPaidOrderSince).toHaveBeenCalledWith('dana@example.test',
    ['972501234567', '0501234567'], due.createdAt);
});
it('stops an opted-out phone', ...);
it('sends step 1 with the first name and the restore token', async () => {
  await runCartSequences({ ...deps, dryRun: false });
  expect(whatsapp.sendTemplate).toHaveBeenCalledWith({ to: '+972501234567', templateName: 'step1',
    language: 'he', bodyParameters: ['דנה'], urlButtonSuffix: 'tok123' });
});
it('schedules step 2 45 minutes after step 1 was sent', ...);
it('finishes as done after the last configured template', ...);
it('in dry run, records dry_run and calls nobody', async () => {
  await runCartSequences({ ...deps, dryRun: true });
  expect(whatsapp.sendTemplate).not.toHaveBeenCalled();
  expect(fake.marked).toContainEqual([1, 1, 'dry-run', 'dry_run']);
});
it('expires a sequence older than 48 hours without sending', ...);
```

`route.test.ts`: 401 without the secret; 200 with `{ skipped: 'not-configured' }` and no `sql` call when config is null.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/cart-sequence/run.test.ts src/app/api/cron/wa-cart-sequences`
Expected: FAIL.

- [ ] **Step 3: Implement**

Per claimed sequence, in this order: expired, paid (`hasPaidOrderSince(email, phoneMatchKeys(phone), createdAt)`), opted out, `claimStep`, send, record, advance or finish. Template for step N is `templates[N - 1]`, language `he`. Logs use `maskPhone`. Add to `vercel.json`: `{ "path": "/api/cron/wa-cart-sequences", "schedule": "* * * * *" }`, keeping the existing cron. `export const maxDuration = 60` on the route.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cart-sequence src/app/api/cron/wa-cart-sequences vercel.json
git commit -m "feat: send cart reminders every minute outside quiet hours"
```

---

### Task 9: Checkout box and sequence start

**Files:**
- Modify: `src/app/checkout/page.tsx` (phone field near line 410)
- Modify: `src/app/api/checkout/route.ts`
- Modify: `src/app/api/checkout/route.test.ts`

**Interfaces:**
- Consumes: Task 7 (`startCartSequence`, `postgresCartSequenceRepository`, `CHECKOUT_CONSENT_TEXT`).
- Produces: `CheckoutRequest.waReminderConsent?: boolean`; the order insert writes `wa_reminder_consent`.

- [ ] **Step 1: Write the failing tests** (in `route.test.ts`, mocking `@/lib/cart-sequence/intake`)

```ts
it('stores the consent and starts a sequence with the order id and catalogue items', async () => {
  await checkout([unit('ai-book', 2)], { waReminderConsent: true, phone: '0501234567' });
  expect(insertValues()).toContain(true); // wa_reminder_consent
  expect(intake.calls[0]).toMatchObject({ orderId: 'order-1', consent: true, rawPhone: '0501234567',
    items: [{ productId: 'ai-book', quantity: 2 }] });
});
it('stores false and starts nothing when the box is unticked or missing', ...);
it('still returns the payment URL when starting the sequence throws', async () => {
  intake.fail = true;
  const res = await checkout([unit('ai-book')], { waReminderConsent: true });
  expect(res.status).toBe(200);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/app/api/checkout`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement**

Route: `wa_reminder_consent` = `body.waReminderConsent === true`; after the order items insert and before the iCount call, `startCartSequence(...)` inside `try/catch` that logs the outcome without the phone. Page: a checkbox under the phone field, `checked` by default, label `CHECKOUT_CONSENT_TEXT`, sent as `waReminderConsent`, styled like the page's other inputs, RTL.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS, the existing checkout tests unchanged.

- [ ] **Step 5: Commit**

```bash
git add src/app/checkout/page.tsx src/app/api/checkout
git commit -m "feat: WhatsApp reminder box at checkout"
```

---

### Task 10: Payment and admin status stop the reminders

**Files:**
- Create: `src/lib/cart-sequence/convert.ts`, `convert.test.ts`
- Modify: `src/app/api/payment/ipn/route.ts` (won PENDING to PAID branch, near line 66)
- Modify: `src/app/api/payment/verify/route.ts` (won branch, near line 39)
- Modify: `src/app/api/orders/route.ts` (`PATCH`)
- Modify: `src/app/api/payment/verify/route.test.ts`

**Interfaces:**
- Consumes: Task 3 (`normalizeIsraeliMobile`).
- Produces:
  - `convertCartSequencesForOrder(orderId: string): Promise<number>`: reads the order's email and phone, then sets every `active` sequence with that `order_id`, that email (case-insensitive) or that normalised phone to `converted` with `converted_at = NOW()`
  - `stopCartSequencesForOrder(orderId: string): Promise<number>`: sets `active` sequences with that `order_id` to `cancelled`

- [ ] **Step 1: Write the failing tests**

`convert.test.ts` (mock `@/lib/db`): the update carries the order id, the lowercased email and `+972501234567` for an order phone `050-123-4567`; a missing order converts nothing and does not throw.
`verify/route.test.ts`: winning the transition calls `convertCartSequencesForOrder('order-1')`; a rejection from it still returns success.
`orders` PATCH: PAID, SHIPPED and DELIVERED call convert; CANCELLED calls stop; PENDING calls neither.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/cart-sequence/convert.test.ts src/app/api/payment src/app/api/orders`
Expected: FAIL.

- [ ] **Step 3: Implement**

In both payment routes call `convertCartSequencesForOrder(id).catch(...)` next to the existing `incrementCouponUsageForOrder` call. Deleting an order changes nothing (spec).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cart-sequence/convert.ts src/lib/cart-sequence/convert.test.ts src/app/api/payment src/app/api/orders
git commit -m "feat: payment and admin status changes stop cart reminders"
```

---

### Task 11: Restore link

**Files:**
- Create: `src/lib/cart-sequence/restore.ts`, `restore.test.ts`
- Modify: `src/types/index.ts` (`CartContextType`), `src/components/CartProvider.tsx`
- Create: `src/app/r/[token]/page.tsx`, `src/app/r/[token]/RestoreCart.tsx`, `RestoreCart.test.tsx`

**Interfaces:**
- Consumes: Task 7 (`RESTORE_TTL_MS`), `getProductById` from `src/lib/products.ts`, `CartItem` from `src/types`.
- Produces:
  - `restoreItemsForToken(token: string, now: Date): Promise<CartItem[] | null>`: null for an unknown token or one whose sequence is older than `RESTORE_TTL_MS`; items rebuilt from the catalogue (`slug`, `name`, `price`, `image` from the product), unknown products dropped
  - `CartContextType` gains `isLoaded: boolean` and `replaceCart(items: CartItem[]): void` (no tracking events, no toast)
  - `/r/[token]`: server page, `robots: { index: false }`, renders `<RestoreCart items={items ?? []} />`

- [ ] **Step 1: Write the failing tests**

```ts
it('rebuilds the cart from the catalogue, dropping delisted products', async () => {
  db.row = { items: [{ productId: 'ai-book', quantity: 2 }, { productId: 'gone', quantity: 1 }], created_at: RECENT };
  expect(await restoreItemsForToken('tok', NOW)).toEqual([expect.objectContaining({ productId: 'ai-book', quantity: 2 })]);
});
it('is null for an unknown token and for one older than 7 days', ...);
```

`RestoreCart.test.tsx` (jsdom, memory `localStorage` stub as in `src/app/payment/success/page.test.tsx`, mocked `next/navigation`): with a stored cart, it waits for `isLoaded`, replaces the cart with the restored items and calls `router.replace('/checkout')`; with no items it keeps the stored cart and still goes to `/checkout`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/cart-sequence/restore.test.ts src/app/r`
Expected: FAIL.

- [ ] **Step 3: Implement**

`RestoreCart` acts only once `isLoaded` is true, because `CartProvider` loads `localStorage` in its own effect, which runs after a child's. It replaces once (a ref guards against a second run).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cart-sequence/restore.ts src/lib/cart-sequence/restore.test.ts src/types/index.ts src/components/CartProvider.tsx src/app/r
git commit -m "feat: reminder link rebuilds the customer's cart"
```

---

### Task 12: Email reminders step aside; email unsubscribe stops WhatsApp

**Files:**
- Modify: `src/app/api/cron/cart-reminders/route.ts` (phase 1 query near line 82, phase 2 query near line 175)
- Create: `src/app/api/cron/cart-reminders/route.test.ts`
- Modify: `src/lib/club-unsubscribe.ts`, `src/lib/club-unsubscribe.test.ts`

**Interfaces:**
- Consumes: Task 6 (`unsubscribeEmailFromClub`).
- Produces: `unsubscribeEmailFromClub` also inserts a `wa_opt_outs` row (`reason 'email-unsubscribe'`) for every phone on `wa_cart_sequences` with that email and sets their active sequences to `opted_out`.

- [ ] **Step 1: Write the failing tests**

`route.test.ts` (mock `@/lib/db`, capture statement text): the phase 1 candidate query contains `NOT EXISTS` over `wa_cart_sequences` matched on `o.id::text`; the phase 2 query contains `NOT EXISTS` over `wa_cart_sequence_messages` with `status = 'sent'` and `interval '7 days'`. `club-unsubscribe.test.ts`: the opt-out insert and the sequence stop run with the email.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/app/api/cron/cart-reminders src/lib/club-unsubscribe.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Phase 1: skip orders that have a sequence. Phase 2: skip a member cart when a step went to the same email (`LOWER(s.email) = mc.email`) with status `sent` in the last 7 days. `dry_run` does not count, so email keeps working during the dry run.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/cron/cart-reminders src/lib/club-unsubscribe.ts src/lib/club-unsubscribe.test.ts
git commit -m "feat: email reminders and unsubscribes respect WhatsApp"
```

---

### Task 13: Admin pages

**Files:**
- Create: `src/app/api/admin/whatsapp/route.ts`, `route.test.ts`
- Create: `src/app/admin/whatsapp/page.tsx`
- Modify: `src/app/admin/page.tsx` (header links near line 303)

**Interfaces:**
- Consumes: `isAdmin`, `unauthorized` from `src/lib/admin-auth.ts`.
- Produces: `GET /api/admin/whatsapp` returns `{ stats: { started: number; sent: number; recovered: number }, sequences: SequenceRow[], optOuts: OptOutRow[] }` for the last 30 days, newest first, at most 200 sequences. `recovered` counts `converted` sequences with a `sent` step before `converted_at`. `SequenceRow = { id: number; createdAt: string; firstName: string; phone: string; email: string; status: SequenceStatus; steps: { step: number; status: string; sentAt: string | null }[]; convertedAt: string | null }`. `OptOutRow = { phone: string; reason: string; optedOutAt: string }`.

- [ ] **Step 1: Write the failing test**

`route.test.ts`: 401 when not admin; with mocked rows, `recovered` counts only conversions after a sent step.

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/app/api/admin/whatsapp`
Expected: FAIL.

- [ ] **Step 3: Implement the route and the page**

The page follows `src/app/admin/members/page.tsx`: a back link, two sections (תזכורות וואטסאפ, רשימת הסרה), the three stats on top, Hebrew status labels (פעיל, קנה, הוסר, בוטל, פג תוקף, הסתיים, נכשל, and `dry_run` shown as ניסיון). Add a "וואטסאפ" link beside the members and coupons links in the admin header.

- [ ] **Step 4: Run to verify it passes, then look at it**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS. Then open `/admin/whatsapp` in the dev server, logged in, and check RTL layout at 375 and 1440 widths.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/admin/whatsapp src/app/admin/whatsapp src/app/admin/page.tsx
git commit -m "feat: admin page for WhatsApp reminders and opt-outs"
```

---

### Task 14: Privacy paragraph

**Files:**
- Modify: `src/app/privacy/page.tsx`

- [ ] **Step 1: Add this paragraph** under its own heading `הודעות וואטסאפ`, in the page's existing style:

> אם סימנתם בעמוד התשלום שתרצו לקבל תזכורת, ולא השלמתם את ההזמנה, נשלח לכם עד שלוש הודעות וואטסאפ עם קישור חזרה לסל, ביום שבו התחלתם את ההזמנה או למחרת. לא נשלח הודעות בלילה (21:00 עד 08:00) ובשבת. אפשר להפסיק בכל רגע: משיבים "הסר" או לוחצים על הכפתור "הסרה מרשימה", ואז לא נשלח יותר הודעות שיווקיות בוואטסאפ ובמייל. ההודעות נשלחות דרך WhatsApp של Meta, שמעבדת אותן לפי מדיניות הפרטיות שלה.

- [ ] **Step 2: Verify**

Run: `npx tsc --noEmit`, then view `/privacy` in the dev server.
Expected: the section renders right to left.

- [ ] **Step 3: Commit**

```bash
git add src/app/privacy/page.tsx
git commit -m "docs: privacy page explains WhatsApp reminders"
```

---

### Task 15: Dry run, then live (controller and human)

No new code unless the checks find a bug, which then gets its own failing test first.

- [ ] **Step 1: Full suite and build**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: all pass.

- [ ] **Step 2: Human steps before deploy**

Run `scripts/create-whatsapp-tables.mjs` once (with the user's go-ahead); the cart templates (wording approved by the client, URL button `https://www.kidcode.org.il/r/{{1}}`, quick reply `הסרה מרשימה`) are approved by Meta; env vars are set in Vercel with `WHATSAPP_DRY_RUN` unset.

- [ ] **Step 3: Deploy, subscribe the webhook, check it**

After the PR is merged and deployed: `node --env-file=.env.local scripts/wa-check.mjs subscribe https://www.kidcode.org.il/api/webhooks/whatsapp`. The developer sends "הסר" to the support line from their own phone and confirms a `wa_opt_outs` row and the dry-run confirmation log line, then deletes that row.

- [ ] **Step 4: One week of dry run**

Each day check `/admin/whatsapp`: sequences start for real checkouts with the box ticked, `dry_run` steps land at 15 minutes, 1 hour and 3 hours outside quiet hours, buyers end as `converted`, nothing steps on Shabbat or at night.

- [ ] **Step 5: Go live**

With the user's approval, set `WHATSAPP_DRY_RUN=false` in Vercel and redeploy. Watch the first day's sends and the number's `quality_rating` (`wa-check.mjs info`).
