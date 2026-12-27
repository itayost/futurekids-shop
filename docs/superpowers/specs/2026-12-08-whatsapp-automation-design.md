# WhatsApp cart reminders and marketing

Date: 2026-12-08. Status: draft, waiting for approval.

## Why

The client asked for WhatsApp reminders to people who leave without paying,
working the way they already do in another shop we run automations for, and she
wants to market to customers over WhatsApp as well. That shop's private
repository is called "the reference project" below; its code is the starting
point for most of this work.

KidCode reminds by email today, and only partly. The hourly cron
(`src/app/api/cron/cart-reminders/route.ts`) has two phases. Phase 1 emails
unpaid orders 24 hours to 7 days old. But every checkout saves a PENDING order
before the customer goes to pay, and on 2026-12-08 not one PENDING or FAILED
order was left of 1,387 orders since January. The only code that removes orders
is the admin's delete button, so unpaid orders are being deleted by hand, and
phase 1 finds nothing to send. Phase 2 emails
club members about saved carts, and keeps working. Nobody is reached on
WhatsApp, where parents actually read messages.

Success looks like this:

- Orders recovered from people who submitted checkout and did not pay.
- A WhatsApp list that grows from the club popup, and that the client can write
  to and send campaigns to herself, without a developer.
- No complaints, and no hit to the number's quality rating with Meta.

## Goals

1. One WhatsApp reminder, 15 minutes after checkout, to a person who submitted
   checkout, agreed to reminders there, and has not paid. The existing email
   follows after 24 hours if they still have not paid. (Changed from up to three
   reminders on 13.12.2026.)
2. A phone field in the club popup that collects WhatsApp marketing consent.
3. An admin area where the client writes a message, submits it to Meta, waits
   for approval, and sends it as a campaign to the WhatsApp list.
4. One do-not-message list that both features honour, fed by "הסר" replies and
   until 16.12.2026 also by an unsubscribe button. Since then no template has one:
   each says "להסרה השיבו "הסר"" in its footer.

## Non-goals

- Reminders to people who never submitted checkout. Nobody else gives a phone.
- A WhatsApp inbox or two-way chat. Opt-outs are actioned; other replies are
  left alone, and the client reads them in her WhatsApp Business app.
- Marketing to past buyers or existing club members who never agreed to
  WhatsApp. The marketing list starts empty.
- Shipping or delivery notifications.
- A package shared with the reference project. Its code is copied and adapted.
- Using the checkout box for anything but reminders about the cart that person
  left. It never adds anyone to the marketing list.

## Anti-goals

These make the work a failure even if everything else runs:

- A reminder reaching someone who has paid, for that cart or any order placed
  after the reminders started. This shop has just fixed one such bug in email
  (PR #38), and the WhatsApp version must not repeat it.
- Any message to a number on the do-not-message list, or to a number that never
  agreed.
- Any message the shop starts at night or on Shabbat. The confirmation of an
  opt-out is not one: it answers a message the customer just sent, so it goes
  out at once (and a held one would fall outside Meta's 24-hour reply window).
- The same reminder or campaign message sent twice to one number.
- Full phone numbers or email addresses in logs.

## Constraints

- **Meta.** A message the business starts must use a template Meta has approved
  in advance. Reminders and campaigns are MARKETING templates. Meta requires the
  recipient's opt-in before messaging them, and charges per marketing message to
  the client's WhatsApp account. A template body cannot start or end with a
  variable, and Meta rejects a body identical to an existing template.
- **Israeli anti-spam law** (Communications Law, section 30A). Advertising needs
  prior consent, with an exception for someone who gave their details while
  buying, if they were told at that moment and could refuse. The checkbox and
  popup wording below aim at that. The client confirms the wording.
- **Stack.** Next.js 16.0.10 and React 19.2, Neon Postgres through
  `@neondatabase/serverless` (HTTP: no multi-statement transactions, so claims
  are single atomic statements), Vercel Pro (per-minute crons are allowed),
  Vitest 4 with jsdom and React Testing Library. Tables are created by
  idempotent scripts in `scripts/*.mjs`, run once by hand.
- **The local `.env.local` points at the production database.** No test may
  write to a real database. Scripts that change tables are run deliberately, once.
- **The repository is public.** No secrets, no client names in commits or PRs.
- **UI.** Hebrew, right to left, matching the existing admin pages' style.

## Approaches

1. **Inside KidCode (chosen).** New admin pages under `/admin`, new tables in
   the same database, new crons next to the existing one, the reference project's modules
   copied in and adapted. Checkout, the popup, payment confirmation and the club
   list already live here, so nothing crosses between systems. The cost is a
   larger codebase and a copy of the reference code that will drift from it.
2. **A separate app, like the reference project.** Its own Vercel project and admin, fed by
   webhooks from KidCode. The reference shop is built that way only because it runs
   on WooCommerce. Here it adds a second login, a second deployment, and a
   missed payment webhook would let a reminder reach a buyer. Rejected.
3. **A shared package used by both shops.** Fixes would reach both, but
   the reference project, which is live, would have to be restructured before KidCode gets
   anything. Rejected for now.

The user picked 1.

## What gets built, by place

### Checkout (`src/app/checkout/page.tsx`, `src/app/api/checkout/route.ts`)

A checkbox under the phone field, ticked by default:

> שלחו לי תזכורות בוואטסאפ על ההזמנה שלי

The phone field's label is "טלפון נייד", since only a mobile gets reminders, and
the email field has the hint "אישור ההזמנה יישלח לכתובת הזאת".

The checkout request carries `waReminderConsent: boolean`. The order row stores
it in a new `orders.wa_reminder_consent` column. When it is true and the phone
is an Israeli mobile, the checkout route creates or refreshes a cart reminder
record (below) after the order insert. A landline or unparseable phone gets no
reminder and no error: checkout must never fail because of WhatsApp.

The box covers cart reminders only. It does not add anyone to the marketing
list.

### Club popup (`src/components/ClubPopup.tsx`, `src/app/api/club/subscribe/route.ts`)

An optional phone field under the email field, with the placeholder
"נייד לוואטסאפ (לא חובה)" and a line under it:

> מבצעים וספרים חדשים ישירות לוואטסאפ. אפשר להסיר בכל עת.

The email placeholder becomes "כתובת מייל" (right-aligned; the typed address
stays left to right). The consent line under the button becomes:

> ההצטרפות כוללת קבלת דיוור מ-KidCode במייל, וגם בוואטסאפ אם הוספתם מספר. אפשר להסיר בכל עת.

Email stays required; the phone is optional. If a phone is given it must be an
Israeli mobile, and the popup shows "זה לא נראה כמו מספר נייד. אפשר לתקן, או
להשאיר ריק." otherwise. A valid phone
upserts a `wa_subscribers` row with the consent text shown and the time. A new
sign-up with a phone that is on the do-not-message list clears it, because the
person has just agreed again, as the email club already does for email.

The popup appears during a sale too, and the phone field appears in both of its
versions (coupon and sale).

### Restore link (new route, for example `src/app/r/[token]/page.tsx`)

The email reminder's "לחזרה לסל שלי" button only opens the homepage. Each
reminder record has an unguessable `restore_token`. The page looks up the
record, rebuilds the cart from its stored items through `CartProvider`, and
sends the visitor to the cart. Prices come from the current catalogue, never
from the record. Items no longer for sale are dropped. A token older than 7 days
or unknown sends the visitor to the cart page as it is.

The reminder templates carry this link as a URL button with a dynamic suffix
(`https://www.kidcode.org.il/r/{{1}}`).

### Privacy page (`src/app/privacy/page.tsx`)

A paragraph on WhatsApp: what is sent, when, how to stop it ("הסר", or the
button), and that Meta processes the messages.

### Database (one new idempotent script, `scripts/create-whatsapp-tables.mjs`)

Phones are stored in E.164 (`+9725XXXXXXXX`).

- `orders.wa_reminder_consent boolean not null default false`
- `wa_subscribers`: phone (key), first name, email, source (`popup`), the
  consent text shown, consented time, created and updated times.
- `wa_subscriber_emails`: phone and email (together the key). `wa_subscribers`
  keeps the latest email only; this keeps every email a number joined with, so
  that a refusal reaches all of them (14.12.2026).
- `wa_opt_outs`: phone (key), reason, the raw message, opted-out time. The
  reason says how the person left; `admin` is a removal by the owner
  (14.12.2026).
- `wa_inbound_messages`: WhatsApp message id (key), phone, body, type, received
  time. The key stops Meta's repeated deliveries being handled twice.
- `wa_cart_sequences`: id, order id (plain text, no foreign key, because the
  admin deletes orders), phone, email, first name, the cart items as JSON,
  `restore_token` (unique), the consent text, status (`active`, `converted`,
  `opted_out`, `expired`, `done`, `failed`), next step, next due time, created,
  updated and converted times. A unique partial index allows one `active` row
  per phone.
- `wa_cart_sequence_messages`: sequence id and step (together the key), status,
  WhatsApp message id, attempts, last error, sent time.
- `wa_templates`, `campaigns`, `campaign_recipients`: as in the reference project's
  `src/lib/db/schema.sql`, without the audience tag (see campaigns below).

### Idle runs (all the every-minute crons)

Since 27.12.2026 a run first asks `src/lib/cron-work.ts` whether it has work, and
stops before the database when it has none. A query a minute kept the database
awake around the clock and used up its monthly compute, which took the shop down.
The answer sits in Next's cache: for the reminders, when the next one is due; for
the campaigns, whether one is sending. Whatever gives a job work calls
`workChanged(job)`: a checkout that starts a series, a campaign that starts or
resumes, and every run that did something. New code that does so must call it
too. The first run of each hour looks in the database anyway, so work whose call
was missed waits an hour at most.

### Cart reminder sending (`/api/cron/wa-cart-sequences`, every minute)

Timing, copied from the reference project's `src/lib/cart-sequence/steps.ts`: step 1 at 15
minutes after the order was created, step 2 45 minutes after step 1 was sent,
step 3 2 hours after step 2. A sequence older than 48 hours expires. A failed
send retries every 5 minutes, up to 3 attempts. A phone that started a sequence
in the last 24 hours does not start another; a second checkout in that time
refreshes the active sequence's items, order id and token instead.

Every step, inside the claim or immediately before sending, checks all of the
following, and stops the sequence if any fails:

- the sequence is still `active`;
- the phone is not on the do-not-message list;
- no order with status PAID, SHIPPED or DELIVERED exists with the same email
  (case-insensitive) or the same phone (compared after normalising) created at
  or after the sequence started;
- it is not quiet hours.

Claims are single `UPDATE ... RETURNING` statements, as in the existing email
cron. A send that went out but whose recording failed is not retried (the reference project's
`run.ts` lesson: an unknown outcome is treated as sent).

Templates: one per step, Hebrew, MARKETING, body parameter the first name, a URL
button to the restore link, and the footer "להסרה השיבו "הסר"" (until 16.12.2026
a "הסרה מרשימה" quick reply instead). The step 1 template
is required; steps 2 and 3 are optional, and a missing one ends the sequence.
Since 13.12.2026 only step 1 is used: `WHATSAPP_CART_TEMPLATE_STEP2` and `_STEP3`
stay unset. The code for the later steps remains.
The template names live in environment variables, as in the reference project's project.

Template wording, decided by the user on 13.12.2026 and waiting for the shop's
approval, then Meta's. `{{1}}` is the first name. Meta rejects a body that starts
or ends with a parameter, and the restore link is personal, so the link is the
button and not part of the text. The first line ends with a smiling-face emoji
(U+1F60A), left out here:

> היי {{1}}, ראינו שהסל שלך ב-KidCode עדיין מחכה לך
>
> אם משהו נתקע בתשלום, או שיש לך שאלה על הספרים לפני שממשיכים – אפשר פשוט לענות להודעה הזאת ונעזור בשמחה.
>
> להשלמת ההזמנה בכל רגע שנוח לך, לוחצים על הכפתור:

URL button: "להשלמת ההזמנה". Footer: "להסרה השיבו "הסר"". The quick reply "הסרה
מרשימה" was taken off on 16.12.2026 at the shop's request; the edited template
went back to Meta for review the same day, under the same name.

The message invites a reply, so the shop answers replies from the WhatsApp Business app.

### Payment confirmation (`src/app/api/payment/ipn/route.ts`, `src/app/api/payment/verify/route.ts`)

Where each route sets an order to PAID, it also sets every `active` sequence
with that order id, that phone or that email to `converted`. This is the fast
path. The check before each step is the safety net, so a failure here is logged
and never fails the payment route.

The admin's manual status change (`PATCH` in `src/app/api/orders/route.ts`)
does the same: setting an order to PAID, SHIPPED or DELIVERED converts its
sequences, and setting it to CANCELLED stops them. Deleting an order does not
stop them: deletion is treated as tidying the list, and the client is told that
CANCELLED is the way to stop reminders for an order.

### Quiet hours (`src/lib/quiet-hours.ts`)

The existing function stays for email (Friday 16:00 to Saturday 21:30). A new
WhatsApp function adds nights, 21:00 to 08:00, Israel time, on top of Shabbat.
A step or campaign message held by quiet hours goes out after they end, and the
gap before the next step still applies in full, so nobody gets two reminders
back to back.

### Replies and opt-outs (`/api/webhooks/whatsapp`)

- `GET` answers Meta's verification challenge with the verify token.
- `POST` checks the `X-Hub-Signature-256` signature over the raw body with the
  app secret, and rejects anything unsigned. It ignores any event whose
  `metadata.phone_number_id` is not KidCode's.
- Each message's id is stored once, so a repeated delivery is handled once. The
  text is kept only for opt-outs: the sending number is also the support line,
  and ordinary support chats must not pile up in the database. The client reads
  and answers replies in her WhatsApp Business app as she does today.
- A whole-message opt-out phrase ("הסר", "הסירו", "stop" and the rest of
  the reference project's list in `src/lib/inbound/opt-out.ts`, after stripping invisible
  direction marks, emoji and polite words), or a tap on the "הסרה מרשימה"
  button (on no template since 16.12.2026; still honoured), adds the phone to `wa_opt_outs`, stops its active sequence, and sends
  a short Hebrew confirmation as free text (allowed, because the customer has
  just written): "הסרנו אותך מהרשימה. לא יישלחו אליך יותר הודעות שיווקיות
  מ-KidCode, לא בוואטסאפ ולא במייל."
- The phrase list also covers full sentences ("תורידו אותי מהרשימה", "אל תשלחו לי
  יותר הודעות", "לא מעוניינת לקבל הודעות"), still as a whole message. The number
  is also the support line, so a text that may be about an order ("אל תשלחו", "לא
  מעוניינת") removes nobody: the owner reads it and removes the number herself
  (14.12.2026).
- Delivery and read statuses are ignored. Failed statuses are read (14.12.2026):
  some refusals, including the per-person marketing limit (131049), arrive only
  as a failed status after Meta accepted the message, and without reading them
  the campaign page would say "sent" for messages that never arrived.
- An account problem can be reported this way too, minutes after Meta accepted
  the message. The campaign pauses with the reason, also when it has already
  finished, and the person goes back in its queue, so "המשך" reaches them. When
  another campaign of the same message is open, or after 3 attempts, the person
  is marked failed instead (14.12.2026).

**One refusal covers both channels.** A WhatsApp opt-out also unsubscribes
every email known for that phone (on `wa_subscriber_emails` or the cart
sequence) from the club, by setting `club_members.unsubscribed_at`. An email
unsubscribe (`src/app/api/club/unsubscribe/route.ts`) adds every phone known for
that email to `wa_opt_outs`. The law lets a person refuse a sender's advertising,
not one channel of it, and the reference project does the same. A removal by the
owner does the same to both channels, without a confirmation message
(14.12.2026).

### Campaigns

Copied from the reference project's project (`src/lib/templates/*`, `src/lib/campaigns/*`,
`src/app/ops/templates`, `src/app/campaigns`, design in its
`docs/superpowers/specs/2026-09-09-campaign-templates-design.md`) and adapted:

- **The messages list** shows each message with its Meta status (approved,
  pending, rejected with the reason). Opening the page refreshes pending
  statuses from Meta.
- **The editor**: her own title, an optional image, the text with a "הוסף שם
  פרטי" chip and an optional link button. Marketing messages carry no
  opt-out button: the footer asks for a "הסר" reply instead (16.12.2026).
  A live WhatsApp-style preview sits beside the form. Meta's rules are checked as
  she types. Submitting creates the template on Meta.
- **The footer** is the same on every message and cannot be edited: "להסרה
  השיבו "הסר"". It says how to stop; WhatsApp already shows the shop's name
  above the message. The preview shows it (16.12.2026).
- **Images** upload to Vercel Blob for the send-time URL, and through Meta's
  resumable upload API (which needs the app id) for the template example.
- **Sending**: one audience at launch, every `wa_subscribers` row not on the
  do-not-message list. The confirmation shows the exact count that will be
  queued and asks her to type it. Sends are paced at 30 a minute by a
  per-minute cron (`/api/cron/wa-drain-campaigns`), held during quiet hours.
  Each recipient is sent once (the `(campaign, phone)` key), and a message
  never goes twice to the same number even in a later campaign: sending the same
  message again reaches only people who joined since, or whose earlier copy
  failed (14.12.2026). An unknown outcome (for example a timeout, when nobody
  knows whether Meta accepted the message) is never retried: the person is
  marked "לא ידוע" and skipped for good (14.12.2026). An account problem (for
  example no payment method on the WhatsApp account) pauses the campaign at the
  first refusal instead of failing everyone, and "המשך" continues with everyone
  who is left, that person included (14.12.2026). The page has a pause button, and a test send of an
  approved message to one number already on the list, so she sees it on her
  phone before everyone does (14.12.2026). A daily cap
  (`CAMPAIGN_DAILY_CAP`) holds the rest for the next day, set from the
  account's Meta messaging limit as read in stage 1.

### Admin (under `/admin`, guarded by `isAdmin()` from `src/lib/admin-auth.ts`)

New pages. The admin header has one "וואטסאפ" link next to the members and
coupons links, with four tabs inside it, instead of a header link for each
page (14.12.2026):

- **WhatsApp carts**: each sequence, which steps went out, and whether the
  person bought afterwards. A purchase counts as recovered only if a step was
  sent before it.
- **Messages**: the list and the editor described above.
- **Campaigns**: send, progress (queued, sent, failed, unknown, skipped), pause and resume, history.
- **WhatsApp list**: subscribers from the popup, with the consent time.
- **Do-not-message list**: everyone who opted out, with how and when. It is part of the reminders tab (`תזכורות`), not a tab of its own.
- **Removing a number**: a form above that list and on the WhatsApp list tab, for
  a person who asked in words the webhook does not act on. It works for a number
  that is on no list, and it cannot be undone from the admin (14.12.2026).

### The existing email reminders

- Phase 1 (unpaid orders, 24 hours after checkout): goes to everyone who has not
  paid, including people who got the WhatsApp reminder. It skips anyone who
  bought since, by the same email or phone and in any paid status, and sends one
  email a week per customer, because every checkout attempt saves its own order.
- Phase 2 (club members' saved carts): skip the email if a WhatsApp cart step
  went to the same email in the last 7 days, so nobody gets a third reminder.

### Environment variables (names only)

`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`,
`WHATSAPP_APP_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`,
`WHATSAPP_CART_TEMPLATE_STEP1` (and `_STEP2`, `_STEP3`, optional),
`WHATSAPP_DRY_RUN`, `CAMPAIGN_SEND_RATE_PER_MINUTE`, `CAMPAIGN_DAILY_CAP`,
`BLOB_READ_WRITE_TOKEN`.
The crons use the existing `CRON_SECRET` check. In dry run nothing is sent to
Meta; each would-be send is recorded and logged with the phone masked.

**Number connected through the nexora hub.** KidCode is a destination in the
hub: the shop scans the hub's QR setup link, and the hub points the number's
`messages` webhook at `/api/webhooks/whatsapp` with KidCode's verify token.
Meta sends to KidCode and KidCode sends to Meta directly; the hub only holds
the token. In that case:

- `WHATSAPP_HUB_URL` and `WHATSAPP_HUB_API_KEY` replace
  `WHATSAPP_ACCESS_TOKEN`. `WHATSAPP_HUB_URL` is the hub's https origin,
  with no path. The app fetches the token from the hub's credentials API and
  keeps it for 10 minutes. A token set in
  `WHATSAPP_ACCESS_TOKEN` still wins.
- `WHATSAPP_APP_SECRET` is the hub's Meta app secret, since Meta signs every
  webhook with it.
- The webhook's GET check needs only `WHATSAPP_VERIFY_TOKEN`, because the hub
  runs it while connecting, before the number id exists here. Replies and
  opt-outs need no template names.
- The reminder cron gets the token before it picks up any reminder; when the
  hub cannot give one it answers 503 and spends no attempts. Meta's
  invalid-token code (190) drops the cached token, so the retry fetches a
  fresh one.

## Order of work

**Stage 1, shared base and cart reminders.**

1. Meta proven end to end, before any UI. The support line (the number in
   `src/components/WhatsAppFab.tsx`) is connected the way the reference
   project's number was (its design doc, "Meta account facts"): through the
   developer's existing connect page, which runs Meta's coexistence onboarding
   (the client scans a QR code from her WhatsApp Business app, and the number
   stays on her phone). The developer's business becomes partner, so sending
   needs a system-user token from the partner business. KidCode's
   account gets its own webhook address (Meta's per-account callback override),
   so its messages never reach the reference project's handler, which does not
   check which number a message was sent to. A script then sends one approved
   template to the developer's own phone, a test reply reaches KidCode's
   webhook, and the account's messaging limit and verification state are
   written down.
2. Tables, sender, phone normalisation, quiet hours, do-not-message list,
   webhook.
3. Checkout box, sequences, payment stop, restore link, privacy paragraph,
   email overlap rules.
4. Admin carts and do-not-message pages.
5. A week in dry run, checked against real checkouts, then live.

**Stage 2, marketing.**

6. Popup phone field and the WhatsApp list page.
7. Messages list and editor, image upload, Meta submission.
8. Campaign sending and progress.

## Testing

Vitest, with the database and Meta mocked. The reference project's tests come over with its
modules. New tests cover: the checkbox's value reaching the order and the
sequence; a landline getting no sequence and no error; payment converting the
sequence; the check before each step stopping a buyer, including a buyer who
paid on a different order; the restore link rebuilding a cart at current prices;
the popup rejecting a bad phone and accepting none; the night window; and no full
phone in any log line.

## Decided by the user

- Cart reminder consent is a checkbox at checkout, ticked by default, and covers
  cart reminders only.
- Marketing consent is collected in the club popup.
- Both features are built.
- The client writes her own marketing messages, using a copy of the reference project's editor.
- One WhatsApp reminder after 15 minutes, then the email after 24 hours, both to
  the same person if they have not paid (13.12.2026).
- Everything lives inside KidCode.

## My calls (correct any of these)

- The reference project's timing: 48-hour expiry, 24-hour cooldown. Its later steps
  (1 hour, 3 hours) are not used.
- Night quiet hours (21:00 to 08:00) for WhatsApp, on top of Shabbat, for
  reminders and campaigns alike.
- One marketing audience at launch, no tags.
- The restore link, and templates that use it as a button.
- The email overlap rules above.
- A popup sign-up with a phone clears an earlier WhatsApp opt-out.
- A checkout with the reminder box ticked is fresh consent for that order's
  reminders: an opt-out or email unsubscribe from before the checkout does not
  stop them, one after it does. It does not bring the person back to campaigns
  or to email. A repeated "הסר" that stops such reminders is confirmed
  (15.12.2026).
- `WHATSAPP_*` environment names, as in the reference project, not the `META_*` names another project uses.
- Crons in `vercel.json` like the existing one, not Vercel Schedules, to keep
  one mechanism in the project.
- The exact consent text is stored with every consent.
- One refusal covers both channels: WhatsApp "הסר" unsubscribes the email, and an
  email unsubscribe stops WhatsApp.
- The opt-out confirmation goes out at once, even on Shabbat.
- A manual PAID, SHIPPED, DELIVERED or CANCELLED in the admin stops reminders.
  Deleting an order does not, because unpaid orders are deleted routinely and
  nothing shows why. If the client turns out to delete them because she has
  already dealt with the customer, this flips.
- Inbound text is kept only for opt-outs.
- A daily campaign cap set from the account's Meta limit.
- The support line sends everything, connected by the coexistence QR flow, so
  replies reach the client's usual chats. The trade-off: if enough people report
  the messages as spam, Meta can limit the number, and this is the number
  customers use for support. The safeguards above (consent only, opt-out button
  on every message, quiet hours, caps) are what keep that risk low; a separate
  number would isolate it, at the cost of replies nobody sees.

## Left to the builder

File layout inside `src/lib`, how much of the reference project's code is copied as is versus
rewritten, the exact SQL for the phone comparison, the admin pages' layout
within the existing style, and the wording of error messages.

## Open questions for the client

None of these change what gets built; they are needed before going live.

1. **Deleted orders.** Why does she delete unpaid orders? The design assumes
   tidying (see my calls).
2. **Wording.** The client approves the checkbox text, the popup text, and the
   reminder templates, and confirms them against the anti-spam law.
3. **Cost.** Meta bills each marketing message to the client's account.
