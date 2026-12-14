# Club and coupons: implementation plan

**Goal:** One place to find a person, see what they get and take them off marketing; and coupons that can be created, edited, paused and deleted without surprises.

**Architecture:** The same shape as the orders screens. Pure functions in `src/lib/admin/` decide who is listed, what matches and how it reads in Hebrew; components only draw. `members/layout.tsx` and `coupons/layout.tsx` each hold one copy of their data, so going into a person or a coupon and back finds the list, the search and the filter as they were.

**Tech stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, Vitest, Neon.

**Design:** the approved admin mockups, club and coupons part (phone 390 px, computer 1280 px).

**Out of scope:** the WhatsApp screens and the WhatsApp sign-up list. The mockups show a "וואטסאפ" filter and "וואטסאפ ומייל" next to each name; that list does not exist on `main`, so neither is drawn here. They join when the WhatsApp marketing branch merges.

## Global constraints

- Hebrew, RTL. Fixed left-to-right spans for phone numbers, emails and coupon codes.
- No customer details in a URL: a person's page is found by the id of the row, an address to block stays in memory.
- Touch targets of at least 44 px, text contrast of at least 4.5:1, visible keyboard focus.
- Removing or blocking a person never sends them a message.
- Order updates keep going out to a removed person. Only marketing stops.
- Everything today's two pages can do stays possible: counts, search, open carts, paid orders, the export for Excel, create, pause, delete.
- No database change.

## Decisions

- **One list of people**, made on the server from `club_members` and `wa_opt_outs`. A number that opted out and an unsubscribed email that belong together are one line, with the reason the number carries.
- **"כולם" holds whoever joined.** An address that was blocked without ever joining (its row was created by the block, so both dates are equal) is only under "הוסרו".
- **The phone and a missing name come from the person's latest order.** The club itself keeps only an email and a first name.
- **Reasons are told as far as they are known.** The number's reason says whether it was a reply, the button, the email link or the owner. An email on its own has no reason on record, so it reads "הוסרו מהמייל" and does not guess.
- **Removing covers what the page shows.** By email: that email and every mobile number in its orders. By number: the number and every email in its orders. The number is recorded first as removed by the owner, because an opt-out that is already there is never overwritten.
- **There is no way back from the admin**, as in the mockups: only the person can choose to return. The texts avoid guessing a person's gender.
- **A coupon with a date works through that whole day in Israel.** The check compares Israeli calendar days, so coupons that are already stored (midnight UTC, the start of the day) last through their day too.
- **The code of a coupon cannot be changed** once created: orders and the club emails refer to it by name.
- **A coupon is over** when its day has passed or its uses are finished. It shows "הסתיים" in place of the switch, since turning it on would do nothing. Editing the date or the number of uses brings it back.
- **Said out loud, though not in the mockups:** during a sitewide sale no coupon works, and `CLUB10` is the one promised to everyone who joins. Both are facts of the checkout that the owner cannot guess.

## Review focus

1. A phone typed in any form (`050-000-0034`, `+972 50…`) finds the person, and blocks the same number.
2. Someone who is already removed is never offered for blocking again.
3. A removal that fails halfway says so and can be repeated.
4. The last minute of a coupon's day, in winter and in summer time.
5. A coupon switch that did not go through shows the real state.

## Tasks

- [ ] **1. Shared pieces.** Taken out of the orders screens, which keep their tests: `useLoaded` (load, reload, drop outdated answers, refresh a stale tab, end of session), `Toast`, `FilterBar`, `SearchField`, `LoadNotice`, `Facts`, `ConfirmStep`, and `request` / `saveFile` in `src/lib/admin/api.ts`.
- [ ] **2. People on the server.** `src/lib/admin/people.ts` (`mergePeople`, `peopleInFilter`, `countPeople`, `searchPeople`, `readAddress`), `src/lib/marketing-removal.ts` (`removeFromMarketing(address)`), `GET /api/admin/members` answers `{ people }`, `POST /api/admin/members/removals` takes `{ address }`.
- [ ] **3. Club screens.** List, removed list, person, removal and block steps.
- [ ] **4. Coupons on the server.** `israelDay` in `src/lib/israel-time.ts`, inclusive expiry in `src/lib/coupons.ts`, `src/lib/admin/coupons.ts` (`readCouponForm`, `couponState`, texts), `PUT /api/coupons` for editing, checked input on `POST`.
- [ ] **5. Coupon screens.** List with switches, new, page, edit, delete step.
- [ ] **6. Checks.** Full suite, types, lint, the SQL on a throwaway local Postgres, both screens in Chrome at 390, 320 and 1280 px, code review, pull request.
