# Admin frame and orders: implementation plan

**Goal:** Give the admin its own frame with one menu, and make the daily job (pack, export to Chita, mark as sent) a short path on a phone.

**Architecture:** `src/app/admin/layout.tsx` renders a client `AdminShell` that owns the login, the header, the menu and one shared copy of the orders. Pure functions in `src/lib/admin/` decide what is ready to ship, what matches a search and how it reads in Hebrew; the components only draw the result. The shop parts of the root layout are hidden on `/admin`.

**Tech stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, Vitest, Neon.

**Design:** the approved admin mockups, orders part (phone 390 px, computer 1280 px).

**Out of scope:** club, coupons and WhatsApp screens. They get the frame and the menu now and their own redesign later.

## Global constraints

- Hebrew, RTL. Fixed left-to-right spans for phone numbers, emails and order numbers.
- No customer details in a URL: search and filter live in memory, not in the query string.
- Touch targets of at least 44 px, text contrast of at least 4.5:1, visible keyboard focus.
- Marking an order never messages a customer. Nothing here may change that.
- Everything today's page can do stays possible: all five statuses, delete with a second step, the pre-order option, bundle discount, shipping cost, login and logout.

## Database

Two nullable columns on `orders`, added by `scripts/add-order-shipping-dates.mjs`:

| Column | Set | Cleared |
|---|---|---|
| `exported_at` | when the order goes into a downloaded Chita file | when it goes back to PENDING or CANCELLED: if it returns, it needs a new file |
| `shipped_at` | when the status becomes SHIPPED | when it goes back to PENDING, PAID or CANCELLED |

The script runs **before** the deploy: the new code reads both columns. The old code ignores them, so running it early is safe.

## Decisions

- **A file holds exact orders.** "Download" exports paid orders that were never in a file; "download again" gives the last file of that type, with its date unchanged, so orders left from an earlier file are not uploaded twice. An order that arrives between the download and the marking is neither marked nor exported twice.
- **Bulk changes carry the status they start from** (`from`). An order that was cancelled in another tab is not turned into a sent one.
- **The export is a POST.** It now writes, so it must not run from a prefetch or a pasted link.
- **Orders waiting for a pre-order book** are outside the count and the files until the option is ticked, as today.

## Review focus

1. An order is paid after the files were downloaded: it stays unticked, unmarked and offered as a new file.
2. Only one of the two files was downloaded: the other stays offered, and only the first can be marked.
3. The session ends while the page is open: the next action shows the login, not a silent failure.
4. A status change fails: the screen says so and the order keeps its old status.
5. An old order has no shipping method, no sent date, or a product that left the catalog: it still opens and reads well.

## Tasks

### 1. Orders logic (`src/lib/admin/orders.ts`, `src/lib/admin/orders-text.ts`)

Types `AdminOrder`, `OrderStatus`, `OrderFilter = 'ready' | 'unpaid' | 'sent' | 'all'`.

- `ordersInFilter(orders, filter)`, `countOrders(orders)`: PAID, PENDING, SHIPPED + DELIVERED (newest sent first), everything.
- `searchOrders(orders, query)`: name, email, city, phone digits in any format.
- `shippingQueue(orders, { includePreorders })`: `fresh` and `inFiles` per shipping type, `other` without a shipping method, `held` waiting for a book, `readyCount`, `filesAt`.
- Text: `formatWhen`, `statusLabel`, `itemsText`, `shippingText`, `queueText`, `ordersCount`, `displayPhone`, `formatMoney`, `contactLinks`.

### 2. Server (`/api/orders`, `/api/admin/orders/export`, the script)

- `PATCH /api/orders` takes `orderId` or `orderIds` (up to 500) with `status` and an optional `from`; answers the orders it changed, or 404 when it changed none.
- `GET /api/orders` adds `exported_at` and `shipped_at`. Since 27.12.2026 it answers the orders that wait for something and those ordered or sent in the last 30 days, with `older: { all, sent, version }`: the filter numbers, and a mark that moves when an older order changed, so a screen that holds them reads them again. `?part=older` answers the rest, which the screens load only for a search, an old order, a club member's orders, or the end of a list.
- `POST /api/admin/orders/export` takes `{ type, again, preorders }`, answers the CSV and stamps exactly the orders in it; 409 when there are none.

### 3. Frame (`AdminShell`, `AdminLogin`, `AdminHeader`, `AdminMenu`, `HideOnAdmin`)

- Login for every admin page, with its own words for a wrong password and for too many tries.
- Header and four areas: on a phone a bar at the bottom, on a computer a bar at the top. Focused screens keep only the way back on a phone.
- Root layout: shop bars, cart, popup, chat button, accessibility button and marketing tags stay off `/admin`.

### 4. Orders list (`/admin`)

Ready card, search over all orders, filters with counts, rows on a phone and a table on a computer, 50 at a time.

### 5. Order page (`/admin/orders/[id]`)

Status with its one next step, contact buttons, facts, items and totals, other statuses, delete with a second step.

### 6. Shipping (`/admin/ship`)

Download, upload, mark. Undo for the whole batch from the list.

### 7. Check

Full suite, types, lint; every screen at 390 and 1280 px with sample data; SQL against a local Postgres; code review.
