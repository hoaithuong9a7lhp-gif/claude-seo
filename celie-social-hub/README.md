# CELIE SOCIAL HUB

Social media management and local customer acquisition for **Celie Nail Studio**, an American Retro
boutique nail studio in Tân Phú, Ho Chi Minh City. One desk for the whole team: plan and approve
posts, answer messages by hand, look after local and international customers, run *The First Celie
Girls* founding-customer campaign, and pay cashback with a clear audit trail.

![Dashboard in Vietnamese with fictional demo data](docs/images/dashboard.png)

**Built for people, not bots.** Every post is approved by a person before it goes out. Personal
profiles are always operated by hand. Every message is written one-to-one, and follow-ups go only to
customers who agreed to be contacted. The hub connects through official OAuth and APIs only. It never
stores account passwords or session cookies, and it never sends friend requests, scrapes friend lists,
sends bulk messages or works around platform checks. When an integration is not configured, the UI
says so: nothing is ever shown as published or sent unless the platform confirmed it.

## Modules

| Module | Route | What it does |
|---|---|---|
| Dashboard | `/` | Today's work, KPIs, campaign progress, acquisition trend, upcoming appointments |
| Social Profile Manager | `/social-profiles` | Every account, its owner, operator, schedule and connection (OAuth or manual) |
| Content AI Studio | `/content` | Trilingual captions (vi/en/zh), duplicate check, review and approval, scheduling |
| Media Library | `/media` | Photos and videos in R2 with alt text and usage rights (owned, licensed, consent obtained) |
| Content Calendar | `/calendar` | Scheduled and published posts, shoots, campaign windows |
| Community Manager | `/community` | Inbox for Page, Instagram, Zalo, web, phone and walk-in conversations |
| Local CRM | `/customers/local` | Neighbourhood customers, consent history, follow-ups, segments |
| International CRM | `/customers/international` | Visitors and expats: language, country, stay dates |
| Creator Management | `/creators` | Creator applications, reviews and collaborations with a 7-day verification window |
| Daily Task Scheduler | `/tasks` | Daily plan generated from templates; every task is done by a person |
| Campaign Management | `/campaigns` | Eligibility, slots, enrolments, referrals, sponsorship disclosure |
| Cashback | `/cashback` | Approval and payment of payouts, with separation of duties |
| Bookings | `/bookings` | Appointment book and service menu |
| Analytics | `/analytics` | Acquisition, bookings, campaigns, content and social metrics (no estimates) |
| User Roles & Permissions | `/users` | Staff accounts, system and custom roles |
| Audit Logs | `/audit-logs` | Append-only log of sign-ins, data access, approvals, payouts, settings |
| System Settings | `/settings` | Studio details, brand voice, approval rules, branches, integrations, keys |

### The First Celie Girls

Founding customers choose any service worth up to **300,000 VND**. After the visit is verified by a
person, part of the price is paid back so the effective price is **68,000 VND** (maximum cashback
**232,000 VND**). Slots are limited and numbered. Creator collaborations have a 7-day window to share
honest, clearly disclosed content. Referrals are tracked. Cashback is approved by one person and paid
by another. **No review or rating, on Google or anywhere else, is ever a condition.** The rule is
enforced in the campaign schema, not just in policy text.

## Language

The interface is in **Vietnamese** by default. English is available from the account menu (and on
the sign-in page); the choice is remembered in the browser. Dates are shown day-first in Ho Chi Minh
City time and amounts in VND. Text typed by staff, such as customer names, notes and captions, is
never translated. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#9-interface-language) for how
translations work and how to check them.

## Live and mock integrations

| Integration | Live when | Otherwise |
|---|---|---|
| Meta Graph API (Pages, Instagram business) | `META_APP_ID` + `META_APP_SECRET` set | *Not configured*: profiles are operated manually and connect/publish/sync calls return 503 |
| AI captions and translation (Anthropic) | `AI_PROVIDER = "anthropic"` + `ANTHROPIC_API_KEY` | *Mock*: labelled offline templates; translation is unavailable rather than faked |
| Media storage (R2) | `MEDIA` binding | uploads unavailable |
| Background jobs (Queues) | `JOBS` binding | publishing runs inside the five-minute cron |

The status is shown in the top bar and in **Settings -> Integrations** (`GET /api/integrations/status`).

## Quick start

Requires Node.js 22.13+.

```bash
cd celie-social-hub
npm install
npm run keys:generate -- --write   # .dev.vars with fresh local keys (git-ignored)
npm run db:migrate:local
npm run build
npm run db:seed:local              # optional fictional demo data; prints staff passwords once
npm run dev:api                    # terminal 1: Worker + API on :8787
npm run dev                        # terminal 2: UI on http://localhost:5173
```

The demo seed creates one account per role (`owner@celie.demo`, `admin@`, `marketing@`, `content@`,
`community@`, `finance@`, `analyst@`). Each must choose a new password at first sign-in. Without demo
data, create the first owner with the bootstrap endpoint described in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#2-local-development).

Demo data is fictional: names are invented, addresses use `example.com`, there are no phone numbers,
every customer is tagged `demo`, and social metrics are marked *Entered by hand*. No profile is
connected and no publish job exists, so the demo never pretends an API call succeeded.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `npm run dev:api` | Vite UI with hot reload / Worker on port 8787 |
| `npm run preview` | Build and serve everything from the Worker |
| `npm run typecheck` | TypeScript for app, worker and tests |
| `npm test` | Unit and integration tests (Vitest, real migrations on an in-memory D1) |
| `npm run db:migrate:local` / `:remote` | Apply `migrations/` to D1 |
| `npm run db:seed:local` / `db:seed:sql` | Load demo data locally / write `seed-output.sql` for staging |
| `npm run keys:generate` | Print fresh secrets (`-- --write` creates `.dev.vars`) |
| `npm run i18n:check` | List missing Vietnamese translations and untranslated interface text |
| `npm run deploy` | Build and deploy the top-level Worker (use `wrangler deploy --env production` for production) |

## Stack

React 19, TypeScript, Tailwind CSS 4, Radix/shadcn-style components, TanStack Query and Recharts on
the front end. A single Cloudflare Worker (Hono) serves the API and the built app, with D1, R2, Queues
and Cron Triggers. Field-level AES-256-GCM encryption for personal data, HMAC blind indexes for
duplicate checks, PBKDF2 passwords and role-based access control are built in.

Design: American Retro editorial. The palette is Cherry Wine `#7D292F`, Butter Cream `#F4EBD8`,
Espresso `#392923` and Olive Green `#62684E`, set in Fraunces and Be Vietnam Pro.

## Documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Principles, system overview, code layout, workflows, scheduled work |
| [docs/ERD.md](docs/ERD.md) | Database tables and relationships |
| [docs/API.md](docs/API.md) | Every endpoint with its permission |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Local setup, Cloudflare resources, secrets, Meta app, staging, production |
| [docs/SECURITY.md](docs/SECURITY.md) | Platform rules, campaign rules, data protection, roles, key rotation |

## Project layout

```
celie-social-hub/
  migrations/   D1 schema, system roles, task templates, launch campaign
  shared/       Code shared by Worker and UI (constants, permissions, campaign maths)
  worker/       Cloudflare Worker: routes, domain services, integrations, jobs, demo seed
  src/          React app: one folder per module under src/pages
  tests/        Unit and integration tests, D1 shim over node:sqlite
  scripts/      Demo seeding, key generation, translation checker
  docs/         Documentation
```
