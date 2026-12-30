# Crave Junction POS

Mobile-first counter POS, kitchen display, and receipt app built with Next.js App Router, TypeScript, Tailwind CSS, and PostgreSQL. The server uses Postgres.js with parameterized queries. Kitchen and POS updates use short HTTP polling; no WebSocket or external realtime service is used.

## Project structure

```text
.
  .env.example
  .eslintignore
  .eslintrc.json
  .gitignore
  .nvmrc
  README.md
  middleware.ts
  next-env.d.ts
  next.config.ts
  package.json
  pnpm-lock.yaml
  postcss.config.mjs
  tailwind.config.ts
  tsconfig.json
app/
  actions.ts                       Signed login and server-side POS / kitchen / invoice operations
  admin/page.tsx                   Phase 2 admin placeholder
  analysis/page.tsx                Admin-only sales and dish analysis
  api/kitchen/queue/route.ts       Kitchen cards, polled every 2 seconds
  api/pos/tables/route.ts          Table status and open takeaway, polled every 3 seconds
  api/pos/order/[orderId]/route.ts Current order lines, polled every 2 seconds
  apple-icon.tsx                   Generated iOS home-screen icon
  globals.css                      Mobile safe areas and thermal print styles
  kitchen/page.tsx                 Kitchen display route
  layout.tsx                       Metadata, viewport, and Mumbai region
  login/page.tsx                   Email and password login
  manifest.ts                      Installable PWA manifest
  page.tsx                         Root redirect handled by middleware
  pos/page.tsx                     Counter POS route
  print/[invoiceId]/page.tsx       Receipt route
db/schema.sql                      Tables, indexes, trigger, functions, and seed data
public/icon.svg                    PWA icon
src/components/
  kitchen-screen.tsx               Polling kitchen queue, sound, vibration, wake lock
  analysis-dashboard.tsx            Earnings, dish trends, payment mix, and combo patterns
  logout-button.tsx                Signed-session logout control
  pos-screen.tsx                   Mobile POS, categories, order, and bill sheets
  receipt-screen.tsx               Print and PDF share flow
src/lib/
  db.ts                            Postgres.js pool
  session.ts                       HMAC-signed HttpOnly session cookie
  types.ts                         Shared POS, order, and kitchen types
```

## Postgres setup

The app requires Node.js 20 or later.

### Local Postgres.app on Mac

1. Start Postgres.app.
2. Create the local database and load the schema:

   ```bash
   createdb crave_junction
   psql -p 5432 -d crave_junction -f db/schema.sql
   ```

3. Copy `.env.example` to `.env.local` and set the local database URL. With Postgres.app’s default local trust setup, use your Mac username:

   ```dotenv
   DATABASE_URL=postgresql://YOUR_MAC_USERNAME@localhost:5432/crave_junction
   SESSION_SECRET=replace-with-a-long-random-secret
   ```

### Neon

1. Create a Neon project and copy its **pooled** connection string.
2. Paste `db/schema.sql` into the Neon SQL Editor and run it once against the new database.
3. Set `DATABASE_URL` to the pooled URL and `SESSION_SECRET` to a new random value in the deployment environment. The Postgres.js client sets `prepare: false` for Neon pooler compatibility.

Generate a session secret with `openssl rand -base64 32`. Keep `.env.local` out of version control.

The database connection and credentials stay on the server. There is no RLS in this single-tenant v1: route handlers, server actions, and middleware enforce roles, and all user input is sent through parameterized Postgres.js queries.

## Default login accounts

The setup SQL seeds these six accounts:

| Email | Password | Role | Home |
| --- | --- | --- | --- |
| `staff1@cravejunction` | `staff1` | STAFF | `/pos` |
| `staff2@cravejunction` | `staff2` | STAFF | `/pos` |
| `kitchen@cravejunction` | `kitchen@cravejunction` | KITCHEN | `/kitchen` |
| `kapil@cravejunction` | `Kapil811` | ADMIN | `/pos` |
| `Apit@cravejunction` | `Arpit123` | ADMIN | `/pos` |
| `Krishna@cravejunction` | `Krishna123` | ADMIN | `/pos` |

### Change these default login credentials before production

The v1 credentials table stores plain-text passwords for this closed internal tool. Replace all six seeded passwords and emails in Supabase before production use. Phase 2 should hash passwords with bcrypt and move the login identities into Supabase Auth or a securely managed credential store, then re-enable strict RLS policies. The SQL marks this follow-up at the credentials column and RLS setup.

## Run locally

```bash
pnpm install
cp .env.example .env.local
# Set DATABASE_URL and SESSION_SECRET in .env.local.
pnpm dev
```

Open `http://localhost:3000`. Use `staff1@cravejunction` / `staff1` for POS or `kitchen@cravejunction` / `kitchen@cravejunction` for the kitchen display after loading `db/schema.sql`.

Useful commands:

```bash
pnpm typecheck
pnpm lint
pnpm build
```

## Deploy to Vercel

1. Import this repository into Vercel and use the Next.js preset.
2. Add `DATABASE_URL` and `SESSION_SECRET` to the Vercel project. Use Neon’s pooled URL for `DATABASE_URL` and a production-only session secret.
3. Set the Vercel Function Region to **Mumbai (`bom1`)**.
4. Deploy on Node.js 20 or later. Check `/login`, `/pos`, `/kitchen`, and `/print/[invoiceId]` on the HTTPS deployment.

## Phone setup

### Install the POS

- **Android Chrome:** open the site, use the browser menu, and choose **Install app** or **Add to Home screen**. Launching the installed app uses the standalone display mode in `app/manifest.ts`.
- **iPhone / iPad Safari:** open the site, tap **Share**, choose **Add to Home Screen**, then launch the saved icon. Safari controls the iOS home-screen display behavior.
- Safe-area padding is applied to the top bar and sticky bottom actions. The layout uses `100dvh` so the browser’s changing address bar does not cover the POS.

### Kitchen phone

Keep `/kitchen` open on the kitchen phone and sign in with the KITCHEN account. On the first visit, tap **Tap to enable new order sound** once so the browser can unlock audio. The app remembers this choice on that device; the speaker button can toggle it later. A newly seen pending line plays a short generated two-tone alert and requests vibration when the device supports it. The page requests a screen wake lock while visible; browser and operating-system power settings can still release it, and returning to the page requests it again.

### Receipt printing and sharing

After **Confirm & Print**, the phone opens `/print/[invoiceId]` and invokes the browser print flow. On mobile, use **Share receipt** to generate an 80 mm PDF and share it through the operating system’s Web Share sheet when supported. If file sharing is unavailable, the button downloads the PDF. On a counter computer, the same route prints at 80 mm; configure the browser or printer for silent kiosk printing if desired.

## Scope notes

- Bills are the sum of active order lines. No tax, GST, GSTIN, or tax split is included.
- The sample menu includes the acceptance-flow items Steam Momos and Sizzling Brownie; Momos is included as a category for that kitchen flow.
- Admin CRUD, inventory, reports, exports, and stock deduction through `menu_recipes` are Phase 2. The `raw_materials` and `menu_recipes` table names are reserved and are not created by the v1 schema.
- Live updates use 2–3 second polling from `/api/kitchen/queue`, `/api/pos/tables`, and `/api/pos/order/[orderId]`. Polling pauses in a hidden tab and refetches when visible.
- Kitchen status changes and all POS writes are server actions backed by parameterized Postgres.js queries.
- The `/analysis` page is restricted to ADMIN and summarizes billed sales, dishes sold today, popular dishes/categories, payment mix, and items commonly ordered together. Expense figures are not shown because v1 has no expense ledger.
