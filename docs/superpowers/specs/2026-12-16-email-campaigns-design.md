# Email campaigns in the admin: design

Status: draft for approval, 16.12.2026
Mockups: the "מיילים (הצעה)" row of the all-pages design canvas (six screens, approved 16.12.2026)

## Intent

The shop can send WhatsApp campaigns since 16.12.2026, but the WhatsApp list is new and empty. The club email list is where the audience is: 857 members, 841 still subscribed, 181 joined in the last 30 days. The shop (Stav) wants to write a marketing email from her phone, see it in her own inbox, and send it to the club, the same way she sends a WhatsApp message, and then see whether people clicked.

## Goals

- Write, test and send one email to the club from the admin, phone first, in a few minutes.
- Two audiences: the whole club, or club members who never bought.
- Results per email: how many got it, how many clicked the button, how many bounced, how many unsubscribed.
- Every email meets the Israeli spam law and Resend's rules without Stav having to remember anything.

## Non-goals

- Open counts (unreliable in today's mail apps; the mockups show clicks only).
- Scheduling for a later time, A/B tests, more audiences, automated email series.
- A rich text editor, more than one button, links inside the text.
- One campaign that sends both WhatsApp and email.
- Fixing the welcome email, which has no "פרסומת" in its subject and no shop address in its footer. That is a separate small fix.

## Anti-goals (a failure even if everything else works)

- An email reaches someone who unsubscribed, by email or by WhatsApp.
- One person gets the same campaign twice.
- A campaign hurts order and welcome emails. They share the Resend account, and Resend pauses the whole account when bounces stay above 4%.
- An email goes out without "פרסומת:" at the start of the subject, without the shop's name and address, or without a working unsubscribe link.

## Constraints

- **Law** (Israeli spam law, section 30A): "פרסומת" at the start of the subject, the sender's name and address, and a way to refuse. Only people who agreed: the club form says "מצטרפים למועדון החברים ושומעים ראשונים על מבצעים וספרים חדשים". Buyers who never joined the club are not on the list.
- **Resend's acceptable use policy** for bulk email: a valid address and company name, why the person is getting the email, and an easy unsubscribe honored within 7 days. Gmail and Yahoo also expect the List-Unsubscribe and List-Unsubscribe-Post headers (one click). Bounce rate under 4% or sending pauses.
- **Resend limits**: the free plan sends 100 emails a day, so one email to 841 people needs the paid plan (Pro, $20 a month for 50,000 emails, no daily limit). The batch endpoint takes up to 100 emails per call; the account allows 10 calls a second.
- **One refusal**: an unsubscribe from email also stops WhatsApp, and "הסר" on WhatsApp also stops email. Today both go through `unsubscribeEmailFromClub` (`src/lib/club-unsubscribe.ts`), which sets `club_members.unsubscribed_at`.
- **Quiet time**: no marketing email from Friday 16:00 to Saturday 21:30 (`isQuietHours` in `src/lib/quiet-hours.ts`).
- **The repo is public**: no account ids, keys or private names in code, docs or commits.
- **Stack**: Next.js on Vercel, Neon Postgres, Resend through its REST API with `fetch` (no SDK, as `src/lib/email.ts` does), Vercel Blob for images, Vercel Cron. Hebrew RTL. TypeScript strict. Tests with Vitest and the in-memory Postgres in `src/test/pg.ts`.

## Approaches

| | How | Trade-off |
|---|---|---|
| **A. Our own sender (chosen)** | Our tables and the per-minute cron send through Resend's batch endpoint, the same way WhatsApp campaigns are built. | One list (`club_members`), so one refusal needs no syncing. Clicks counted by our own link. Most code of the three, mostly copied patterns. $20 a month. Resend's docs point newsletters to Broadcasts but allow your own list through the API with the headers above. |
| B. Resend Broadcasts | Copy the club list into Resend at send time; Resend sends and handles unsubscribes. | Free until 1,000 contacts (about a month away), then $40 a month. Two lists: every unsubscribe has to be copied both ways or someone who said no gets messaged. A second list for non-buyers. Resend's unsubscribe page, not ours. |
| Dropped: an outside newsletter tool with a CSV export | No build. | Unsubscribes there never reach our database, so WhatsApp keeps messaging people who refused. |

Itay chose A on 16.12.2026: the one-refusal rule is what can do real harm if it slips, and A keeps it by construction.

## Design

### How it works, start to finish

1. Stav opens מיילים, taps "מייל חדש" and writes. Every change saves as a draft.
2. She sends a test to her own address ("לשלוח אליי"). The test is a real email with "בדיקה ·" before the subject.
3. On the send screen she picks the audience, sees the count, types the count to confirm and sends.
4. The campaign and its recipients are created in one statement, with the count she confirmed. If the count changed since she saw it, nothing is created and she sees the new count.
5. Every minute the cron sends the next batch of up to 100. 841 people take about 9 minutes. Nothing goes out during quiet time; the campaign waits and continues after.
6. Clicks, bounces and unsubscribes come back through our click link, a Resend webhook and the unsubscribe link, and the result screen shows them.

### Data

New tables, created by `scripts/create-email-campaign-tables.mjs` from one shared schema list (like `scripts/whatsapp-marketing-schema.mjs`) that the test database also loads.

- `email_campaigns`: one row per email. Content: `name` (Stav's own label), `subject` (without the prefix), `preheader`, `image_url`, `headline`, `body` (plain text), `button_label`, `button_url`. State: `status` (`draft`, `sending`, `paused`, `done`), `audience` (`all`, `non_buyers`), `dry_run`, `note` (why it paused, in Hebrew), `revision` and `editor` (the same guard against two screens overwriting each other as `wa_templates`), `tested_revision` (the revision the last test send was made of), `created_at`, `updated_at`, `started_at`, `finished_at`.
- `email_campaign_recipients`: one row per person per campaign, primary key (campaign, email). `first_name`, `status` (`queued`, `sending`, `sent`, `dry_run`, `failed`, `unknown`, `skipped`, `cancelled`), `attempts`, `claimed_at`, `sent_at`, `resend_id`, `last_error`, and results: `clicked_at`, `bounced_at`, `complained_at`, `unsubscribed_at`.
- `email_bounces`: addresses that bounced for good (`email` primary key, `bounced_at`, `source`). Any address here gets no campaign email.

Only one campaign is open (`sending` or `paused`) at a time.

### Who gets it

One SQL fragment, used for the count Stav confirms and for the rows that are created:

- `club_members` with `unsubscribed_at IS NULL`, and no row in `email_bounces`;
- for `non_buyers`, also no order under the same email (compared trimmed and lowercased) with status `PAID`, `SHIPPED` or `DELIVERED`.

Today that is 841 and 424. The rows record the list at the moment of sending. Someone who unsubscribes or bounces before their turn is marked `skipped` when their turn comes, not sent to.

### The email

One pure function builds the HTML and a plain text version from the campaign's content, the person's first name and their links. Same look as the welcome email (`src/lib/welcome-email.ts`): table layout, inline styles, cream background, white card with a 4px ink border, pink button, gray footer. Everything Stav typed is escaped.

- Subject: `פרסומת: ` and her subject. The prefix is always added by the code, never typed.
- Preheader: the hidden first line that inboxes show after the subject.
- Image on top when there is one, with the headline as its alt text.
- Body: blank lines split paragraphs. «שם פרטי» becomes the person's first name; without a name, "היי «שם פרטי»," becomes "היי,".
- Button: her label, linking through our click link.
- Footer: "KidCode, ספרי מדע וטכנולוגיה לילדים", the shop's postal address, kidcode.org.il, "קיבלת את המייל כי אישרת לקבל עדכונים מ-KidCode." and the unsubscribe link in ink color, underlined.
- Headers: List-Unsubscribe and List-Unsubscribe-Post with the person's own link; a Resend tag with the campaign id.

The postal address is a constant in the code. While it is empty, test sends and real sends are refused with a clear message, so no email can go out without it.

### Sending

A new every-minute cron, `/api/cron/email-drain-campaigns`, protected by `CRON_SECRET` like the others. Its loop follows `src/lib/wa-marketing/drain.ts`, with batches instead of single sends:

- In quiet time it does nothing.
- With no campaign sending it stops before the database (since 27.12.2026, see "Idle runs" in the WhatsApp automation design).
- Housekeeping first: rows stuck in `sending` for more than 10 minutes become `unknown` (never resent automatically, so nobody gets it twice); queued people who have since unsubscribed or bounced become `skipped`.
- It claims up to `EMAIL_CAMPAIGN_BATCH_SIZE` (default 100) queued people in one statement (`FOR UPDATE SKIP LOCKED`), builds one email each and makes one batch call to Resend with an idempotency key for that claim.
- Success: each person is marked `sent` with their Resend id.
- The whole batch was refused because one email was invalid: the batch is sent again one by one, so one bad address does not hold back 99 people.
- Rate limited (429): the people go back to the queue and the run ends; the next minute continues.
- Out of daily or monthly quota (429 with those types), or the key is rejected (401/403): the people go back to the queue, the campaign pauses with a Hebrew note, and the admin menu shows "!" as it does for WhatsApp.
- No answer or a server error: the same batch is tried once more with the same idempotency key. If that also fails, the people are marked `unknown` and the run ends.
- Bounce guard: once 100 people of a campaign were sent to, if 3% or more of them bounced, the campaign pauses with a note. This stops a bad list before Resend pauses the whole account.
- When nobody is queued, the campaign is marked `done`.

`EMAIL_CAMPAIGN_DRY_RUN` (on unless set to `false`) marks people `dry_run` instead of sending, as WhatsApp did before going live. Test sends are always real.

### Clicks

The button links to `/api/email/click` with the campaign id, the person's address encoded, and an HMAC over both. The route records the first click (`clicked_at`) and redirects (302) to the campaign's stored `button_url`, with `utm_source=email&utm_medium=club&utm_campaign=<id>` added. The target comes from our table, never from the link, so the route cannot be used to redirect anywhere else. A bad signature still redirects to the home page, so a person never sees an error. Mail security scanners sometimes open links, so the count is approximate; HEAD requests are ignored.

### Unsubscribes

The existing link stays (`/api/club/unsubscribe`, which calls `unsubscribeEmailFromClub`). Since 27.12.2026 opening it only asks, with one button: mail security scanners open every link and removed people who never clicked. The button, or the mail app's own unsubscribe button, sends the POST that removes. The campaign email adds `c=<campaign id>` to the link; after unsubscribing, the route also sets `unsubscribed_at` on that person's row in that campaign, for the result screen. The campaign id is not signed: a forged one only miscounts.

### Bounces and spam complaints

A new route, `/api/webhooks/resend`, receives Resend's events and checks their signature with `RESEND_WEBHOOK_SECRET` (Resend signs webhooks in the Svix format; implemented with `crypto`, no new dependency).

- `email.bounced`, permanent bounces only: the address goes into `email_bounces`; the recipient row, found by its Resend id, gets `bounced_at`. Bounces of welcome and cart emails also land in `email_bounces`, so campaigns skip those addresses too.
- `email.complained` (marked as spam): treated as an unsubscribe through `unsubscribeEmailFromClub`, so WhatsApp stops too; the row gets `complained_at`.
- Anything else is acknowledged and ignored. The route answers 200 for events it does not know, so Resend does not retry them.

Before the first real send, addresses that already bounced (every member got a welcome email) are loaded into `email_bounces` from Resend.

### Test send

"לשלוח אליי" sends the current content to the address typed on the check screen, with "בדיקה · " before the subject. If that address is a club member, the email uses their first name. At most 10 test sends per campaign per hour. A test send records `tested_revision`; the send screen can be opened only when the tested revision is the current one, so what goes out is what she checked.

### Admin screens

As in the mockups, in the admin's existing look and components:

- `/admin/emails`: "מייל חדש", the audience count line, and the sections נשלח עכשיו (with progress), טיוטות, כבר נשלחו. A paused campaign shows its note and a "להמשיך" button.
- `/admin/emails/new` and `/admin/emails/[id]` for a draft: the writing screen with the three steps (כתיבה, בדיקה אצלי, שליחה) and the כתיבה / איך זה ייראה tabs. The preview renders the real email HTML in a sandboxed iframe. Drafts can be deleted.
- `/admin/emails/[id]/check` and `/admin/emails/[id]/send`.
- `/admin/emails/[id]` once sent: the result screen, with "לעצור את השליחה" while it is sending (the people not yet sent to become `cancelled`) and "להעתיק למייל חדש".
- The menu gets a fifth item, מיילים, with the mail icon; the bottom bar becomes five columns.
- Image upload reuses `readImage` and Blob storage from `src/lib/wa-marketing/images.ts`, in an `email-images` folder; JPEG or PNG only.
- The button target is a list of shop pages plus "קישור אחר" (https only).

All admin API routes check the admin session like the existing ones.

### Configuration

New: `EMAIL_CAMPAIGN_DRY_RUN`, `EMAIL_CAMPAIGN_BATCH_SIZE` (1 to 100), `RESEND_WEBHOOK_SECRET`. Existing and reused: `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `UNSUBSCRIBE_SECRET`, `CRON_SECRET`, `BLOB_READ_WRITE_TOKEN`, `NEXT_PUBLIC_APP_URL`.

## Testing

Tests first, as in the rest of the repo, 80% coverage or more:

- The email builder: prefix always present, escaping, the first-name rule, footer contents, the refusal while the address is empty, headers.
- The audience fragment on the test database: unsubscribed, bounced, buyers by status, case and spaces in addresses, the count check.
- The drain loop with a fake Resend: quiet time, each error kind above, the one-by-one fallback, the retry with the same key, the bounce guard, stuck rows, dry run.
- The click and webhook routes: signatures, the stored target, unknown events, complaints stopping WhatsApp too.
- The admin API routes and screens, following the WhatsApp tests.
- The one-refusal test (`one-refusal.test.ts`) extended to campaign email.

## Going live

1. Merge with dry run on; check that Vercel really deployed.
2. Create the tables on the production database (needs Itay's yes).
3. The shop: Resend's paid plan; the shop's postal address; the webhook in Resend's dashboard and its secret in Vercel.
4. Load earlier bounces into `email_bounces`.
5. One dry-run campaign, then a real test send.
6. `EMAIL_CAMPAIGN_DRY_RUN=false` and redeploy (needs Itay's yes).

## Decided by Claude (Itay can overrule)

- One open campaign at a time.
- A test send of the current version is required before sending.
- A spam complaint counts as an unsubscribe, for WhatsApp too.
- The 3% bounce guard after 100 sends.
- The stop button while sending, and deleting drafts (neither is in the mockups).
- UTM tags on the button link.
- The postal address as a constant in the code, with sends refused while it is empty.
- A plain text version next to the HTML.

## Left to the builder

- Exact SQL and the split into files, following `src/lib/wa-marketing/`.
- Image size limit and how the editor saves (on each change or on leaving a field).
- How to fetch earlier bounces from Resend (its API or a dashboard export).
- Confirm against Resend's docs at build time: the idempotency key window, the webhook signature format and event names, and the error types for quota and rate limits.

## Open with the shop

- The postal address for the footer.
- Moving to Resend's paid plan.
- Optional: send campaigns from a subdomain such as `news.kidcode.org.il`, so inbox providers judge marketing apart from order emails. Needs DNS records on the shop's domain; worth it if adding them is easy.
