# WhatsApp screens: implementation plan

**Goal:** The shop owner writes a WhatsApp message, gets it approved, sees it on their own phone and sends it to the list, from a phone, without having to know what a template or a campaign is.

**Architecture:** The same shape as the orders, club and coupon screens. Pure functions in `src/lib/admin/whatsapp.ts` decide what state a message is in and what waits for the owner; `whatsapp-text.ts` says it in Hebrew; components only draw. `whatsapp/layout.tsx` holds one copy of the messages and the sends, so every screen and the number on the menu agree. The server code of stage 2 stays, with four additions listed below.

**Tech stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, Vitest, PGlite, Neon.

**Design:** the approved admin mockups, WhatsApp part (phone 390 px, computer 1280 px).

**Out of scope:** how a removed person joins WhatsApp again. Two versions were drawn and the choice is open, so the screen after joining stays as it is today.

## Global constraints

- Hebrew, RTL. Fixed left-to-right spans for phone numbers, emails and links.
- No customer details in a URL or in a log.
- Touch targets of at least 44 px, text contrast of at least 4.5:1, visible keyboard focus.
- The words "קמפיין" and "תבנית" appear nowhere on the screens.
- The tables of stage 2 do not exist on production yet, so their script may still change. Nothing here runs it.
- Nothing is merged, deployed or sent as part of this work.

## What must not be lost

Each of these is a rule from stage 2 and keeps a test:

1. The number of people is typed by hand, and asked again after any change or unclear answer.
2. The browser sends the mode it showed (practice or real), and the server refuses when its own mode differs.
3. A message that is being sent shows the send, never another send form.
4. One press sends once, also when two events arrive together.
5. An answer that may have been lost on the way is worded as unclear, never as "try again".
6. Someone whose result is unknown is never sent to again. Someone who was not reached can be.
7. A test goes only to a number on the list, and the tester is told they will get the message again.
8. The state refreshes every 15 seconds while a send runs and for ten minutes after it.
9. A message that may have reached Meta is never deleted or overwritten by itself.
10. Text typed by the owner is drawn as text, never as HTML.

## Screens

| Address | Screen |
| --- | --- |
| `/admin/whatsapp` | מבט כללי: the next thing to do, and what is going on |
| `/admin/whatsapp/messages` | הודעות, grouped by whose turn it is |
| `/admin/whatsapp/messages/new` | the editor, empty |
| `/admin/whatsapp/messages/[id]/edit` | the editor on a draft, or on a copy of a message |
| `/admin/whatsapp/messages/[id]` | one message: waiting, rejected, test, sending, stopped, done |
| `/admin/whatsapp/messages/[id]/send` | the question before the send |
| `/admin/whatsapp/reminders` | תזכורות |

`/campaigns` and `/subscribers` go. The first is now part of the message, the second part of the club.

## Decisions

- **One state per message**, worked out from Meta's status and from its sends: draft, unclear, checking, rejected, unavailable, ready, sending, stopped, sent. Everything on screen follows from it.
- **Practice sends count only while the site is in practice mode.** Once it sends for real, a message that was only practised is "ready" again. A real send is always shown.
- **The steps are the message's own page.** Testing is optional ("לדלג על הבדיקה"), as drawn. Whether the test arrived is asked on the page and stored nowhere.
- **The badge** on the menu counts the messages that wait for the owner; a stopped send shows "!" instead. It reads the stored state and does not ask Meta, so it costs one short request per visit.
- **A rejected message that was fixed and sent again stops waiting.** The new message remembers which one it fixes.
- **A message that never went out can be deleted** by the owner, on request and after a question. Otherwise the badge would stay for a message nobody wants. Meta keeps its copy, which does no harm.

## Additions on the server

- **Drafts are kept while writing.** `PUT /api/admin/whatsapp/messages/drafts` creates or updates one. Sending to Meta reuses the draft's row instead of adding one, so a refusal leaves one draft and not two. A draft that may have reached Meta is left alone.
- **The picture stays with the message.** A copy, a fix and a draft refer to the stored picture by the id of its message. The server reads the address from its own table, never from the browser.
- **Ending a stopped send early.** `PATCH campaigns/[id]` learns `finish`. People still waiting get a new status, `cancelled`: they received nothing, and a later send of the message reaches them.
- **Facts for the screens:** the size of the list and the send rate with the sends, `finishedAt` on a send, `updatedAt` on a message, `nextDueAt` on a reminder, and `GET /api/admin/whatsapp/attention` for the badge.

## Club and popup

- The club list reads the WhatsApp list too: a "וואטסאפ" filter, "וואטסאפ ומייל" or "רק מייל" on every person, the number they joined with, and a column in the Excel file.
- A number belongs to the member with the email it last joined with. A second number with the same email is a line of its own, so that the count equals the list.
- The popup gets the drawn form: visible labels, the "גם בוואטסאפ?" box, and the phone error under the phone. The sale version keeps its headline and its text.

## Review focus

1. Pressing send while the list changed, the mode changed, or the connection dropped.
2. Leaving the editor halfway and coming back, also after a refusal from Meta.
3. A send that stopped for payment: what it says, continuing, and ending it early.
4. The number on the menu goes down once nothing waits.
5. A removed person is in no count and in no send.

## Steps

Each step ends with its tests green and a commit.

- [x] One removal from marketing (`src/lib/marketing-removal.ts`), covering orders, reminders and the WhatsApp list in both directions.
- [ ] Server: ending a send early, the facts for the screens, the badge.
- [ ] Server: drafts, the kept picture, deleting a message that never went out.
- [ ] States, groups and texts as pure functions.
- [ ] Provider, tabs, practice bar, overview, message list, reminders.
- [ ] The editor.
- [ ] The message page: waiting, rejected, test.
- [ ] The question before the send, the running, stopped and finished send.
- [ ] The old screens and their addresses go.
- [ ] Club list, Excel file and popup.
- [ ] A walk through every screen in Chrome at 320, 390 and 1280 px with made-up data.
- [ ] Review, then the pull request.
