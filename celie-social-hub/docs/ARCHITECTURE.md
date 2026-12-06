# Celie Social Hub - Architecture

Celie Social Hub is the internal operations platform for **Celie Nail Studio**, an American Retro
boutique nail studio in Tan Phu, Ho Chi Minh City. It centralises social profile management,
content production with human approval, a consent-first customer CRM (local and international),
creator collaborations, the launch campaign *The First Celie Girls*, cashback, bookings, daily
operator work plans and analytics. It is designed for a single studio today and multiple branches
later.

## 1. Principles

1. **Human in the loop.** AI drafts content; a person approves it. Personal-profile activity is
   always performed by a person. Replies are one-to-one; there is no bulk messaging feature.
2. **Official channels only.** Facebook Pages and Instagram professional accounts are connected
   through Meta OAuth and the Graph API. No passwords, session cookies, scraping, automation of
   personal accounts, fingerprint manipulation or checkpoint bypass - none of these exist in the code.
3. **Consent first.** Customer data is entered manually or submitted voluntarily, follow-ups require
   recorded consent, and withdrawal / erasure / export are first-class operations.
4. **Honest integrations.** A live integration either performs the real API call or fails with an
   explicit `integration_not_configured` / upstream error. Mock functionality (the offline template
   caption generator) is labelled `mock` everywhere it appears, in the API and the UI.
5. **Least privilege.** Every route declares a permission; contact details are masked unless the
   caller holds `customers:pii`, and every reveal is audited.

## 2. System overview

```mermaid
flowchart LR
  subgraph Browser
    SPA[React SPA<br/>Vite + Tailwind + shadcn/ui + Recharts]
  end
  subgraph Cloudflare
    W[Worker<br/>Hono router /api/*]
    A[(Static assets<br/>dist/client)]
    D1[(D1<br/>SQLite)]
    R2[(R2<br/>media bucket)]
    Q[[Queue<br/>celie-hub-jobs]]
    C((Cron<br/>*/5 min, daily))
  end
  META[Meta Graph API<br/>Pages / Instagram]
  AI[Anthropic Messages API]

  SPA -- HTTPS + session cookie --> W
  W -- serves --> A
  W --> D1
  W --> R2
  W -- enqueue --> Q
  Q -- consume --> W
  C -- scheduled() --> W
  W -- OAuth, publish, insights, replies --> META
  META -- webhooks (signed) --> W
  W -- caption drafts / translation --> AI
```

A single Worker serves both the SPA (Workers static assets, SPA fallback) and the JSON API under
`/api/*` (`run_worker_first`). The same Worker exports `scheduled()` (Cron Triggers) and `queue()`
(Queues consumer).

## 3. Code layout

```
celie-social-hub/
  migrations/              D1 SQL migrations (schema + system roles + task templates + launch campaign)
  shared/                  Code shared by Worker and UI - no I/O
    constants.ts           Enumerations (mirror SQL CHECK constraints) and labels
    permissions.ts         Permission catalog + system role matrix
    campaign.ts            Cashback maths, eligibility rules, verification window, transitions
    similarity.ts          Duplicate-content detection (shingle Jaccard)
    format.ts              VND/number/date formatting, masking
  worker/
    index.ts               Entry: fetch (API + assets), scheduled, queue
    env.ts                 Bindings / secrets type
    app.ts                 Hono app: middleware chain + route mounting
    lib/                   Infrastructure: db helpers, crypto, sessions, rbac, audit, csv, http errors
    domain/                Business services with DB access (customers, campaigns, tasks, content...)
    integrations/          External adapters, each reporting its mode (live / mock / not_configured)
      meta.ts              Meta Graph API client (OAuth, Pages, Instagram, messaging, insights, webhooks)
      ai.ts                Caption generation: template (mock) or Anthropic (live)
    routes/                One router per module; validation with zod; permission per route
    jobs/                  Cron dispatcher, queue consumer, publish + metrics sync jobs
    seed/                  Demo data builder (development/staging only)
  src/                     React SPA
    components/ui/         shadcn/ui-style primitives (Radix + Tailwind)
    components/layout/     Shell, sidebar, page header
    components/data/       DataTable, filters, pagination, status badges, charts
    pages/                 One folder per module
    lib/                   API client, auth context, query helpers, i18n, date/number formatting
    i18n/vi/               Vietnamese dictionaries (one file per area, enum labels, server messages)
  tests/
    helpers/               D1 shim over node:sqlite, in-memory R2/Queue, test app factory
    unit/                  Pure logic tests
    integration/           Full HTTP tests against the real router + real migrations
  scripts/                 Seeding, key generation, translation checker
  docs/                    This documentation
```

Layering rule: `routes -> domain -> lib`, and `shared` is importable from everywhere. Routes never
build SQL for another module; integrations never touch the database directly except through the
domain layer that owns the record.

## 4. Request pipeline

```
request
  -> requestId + security headers (CSP, HSTS, nosniff, frame-deny)
  -> CSRF guard: non-GET requires header `X-Celie-Client: web` and a same-origin Origin (if present)
  -> session middleware: cookie `celie_session` -> SHA-256 -> sessions row -> user + role + permissions
  -> route: requirePermission('customers:read') -> zod validation -> domain service
  -> audit(...) on every mutation (actor, action, entity, non-PII metadata, ip, user agent)
  -> JSON envelope  { data } | { data, meta } | { error: { code, message, details? } }
```

Public (unauthenticated) routes: `POST /api/auth/login`, `POST /api/auth/bootstrap` (only while no
users exist and with `BOOTSTRAP_TOKEN`), `GET /api/health`, `GET|POST /api/webhooks/meta`
(signature-verified), `GET /api/integrations/meta/oauth/callback` (state-verified, session required),
and `GET /api/public/media/:id` (HMAC-signed, expiring URL used by Instagram's media fetcher).

## 5. Authentication, sessions and RBAC

- Passwords: PBKDF2-SHA256, 100,000 iterations (Workers maximum), 16-byte random salt, constant-time
  comparison. Accounts lock for 15 minutes after 5 failed attempts.
- Sessions: 32-byte random token in an `HttpOnly; Secure; SameSite=Lax` cookie; only its SHA-256 is
  stored. Sliding expiry (`SESSION_TTL_HOURS`, default 12 h). Logout and password change revoke sessions.
- First owner: `POST /api/auth/bootstrap` with `BOOTSTRAP_TOKEN`, refused once any user exists.
- Roles: seven system roles (owner, admin, marketing manager, content creator, community operator,
  finance, analyst) whose permissions resolve from `shared/permissions.ts`, plus custom roles stored
  in D1. Separation of duties is built in: marketing managers approve cashback, finance pays it.
- Branch scoping: `users.branch_id = NULL` sees every branch; otherwise the user sees rows of their
  branch plus brand-wide rows (`branch_id IS NULL`). Out-of-scope records return 404.

## 6. Data protection

| Data | Storage |
|---|---|
| Customer phone / email / Zalo, private notes | AES-256-GCM (`DATA_ENCRYPTION_KEY`), format `v1.<kid>.<iv>.<ciphertext>`; key id allows rotation with `DATA_ENCRYPTION_KEY_PREVIOUS`, then re-encryption via `POST /api/system/encryption/reencrypt` (see SECURITY.md) |
| Phone / email lookup | HMAC-SHA256 blind index (`BLIND_INDEX_KEY`) on normalised value - dedupe without plaintext |
| Display | Masked hints (`***-***-4821`, `l***@gmail.com`); full reveal requires `customers:pii` and is audited |
| OAuth tokens, payout references, creator contact/payout details | AES-256-GCM |
| Passwords | PBKDF2 hashes only |
| Audit metadata | Never contains contact details or message bodies |
| Webhook payloads | Retained 30 days for debugging, then purged by cron |

Consent: `customers.marketing_consent` is the current state; `consent_events` is the append-only
history (granted / withdrawn / updated, channel list, source, evidence, who recorded it). Follow-up
tasks and segment exports for follow-up only include consenting customers. Erasure deletes the
customer row and dependent rows and writes an `erasure_log` entry containing only a keyed hash.

## 7. Integrations: live vs mock

`GET /api/integrations/status` reports each integration and the UI shows the same pill everywhere:

| Integration | Mode `live` when | Otherwise |
|---|---|---|
| Meta Graph API (OAuth, publish, insights, replies, webhooks) | `META_APP_ID` + `META_APP_SECRET` set | `not_configured`: connect/publish/sync endpoints return HTTP 503 `integration_not_configured`; nothing is marked as published or sent |
| AI captions & translation | `AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` set (model `AI_MODEL`, default `claude-opus-5-5`) | `mock`: offline **template generator** (human-written trilingual templates filled with brand-voice settings), labelled "Template draft - not AI". Translation is unavailable in mock mode (HTTP 503) rather than faked |
| R2 media storage | `MEDIA` binding present | uploads return 503 |
| Queue | `JOBS` binding present | publishing falls back to synchronous processing inside the cron run |

Publishing rules: only `approved` content can be scheduled; only profiles with
`connection_status = connected` (official API) get a publish job; human-operated profiles
(personal accounts, TikTok, Zalo, ...) get a **manual posting task** in the daily plan instead. A job
is marked `succeeded` only when the Graph API returns a post id.

## 8. Key workflows

### Content lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> in_review: submit
  changes_requested --> in_review: resubmit
  in_review --> approved: approve (content:approve, not the author if four-eyes is on)
  in_review --> changes_requested: request changes
  approved --> scheduled: schedule (content:publish)
  approved --> draft: edit (approval revoked)
  scheduled --> approved: unschedule
  scheduled --> publishing: cron picks due item
  publishing --> published: every API job succeeded
  publishing --> failed: any API job failed
  failed --> scheduled: retry
  draft --> archived
  approved --> archived
  published --> archived
```

Editing caption text of an approved or scheduled item automatically returns it to `draft` and
records an `unapproved` review entry - approval always covers the exact text that is published.

### The First Celie Girls (campaign -> verification -> cashback)

```mermaid
sequenceDiagram
  actor Op as Operator
  actor Mgr as Marketing manager
  actor Fin as Finance
  participant API
  Op->>API: POST /campaigns/:id/enrollments {customer, referral_code?}
  API->>API: evaluateEligibility (criteria, slots, new customer, referral)
  API-->>Op: enrolled, slot #n (atomic slot allocation)
  Op->>API: POST /enrollments/:id/complete-service {service_value, booking_id}
  API->>API: cashback = min(value, 300k) - 68k, capped 232k
  Mgr->>API: POST /enrollments/:id/verify {approved}
  API->>API: creates cashback payout (pending)
  Mgr->>API: POST /cashback/:id/approve
  Fin->>API: POST /cashback/:id/mark-paid {method, reference}
```

Creator collaborations are agreed separately: after the service date the creator has the campaign's
verification window (default 7 days) to submit deliverable links; a manager verifies each link and
the presence of the sponsorship disclosure. Nothing is verified automatically, and no campaign can
require a review or rating (the eligibility schema is strict and the deliverable enum has no review type).

### Daily plan

The daily cron (00:05 Asia/Ho_Chi_Minh) and the "Generate plan" button run
`domain/tasks.generateDailyPlan(date)`: enabled templates are matched against the date
(daily / weekdays / weekly), counts are pulled from live data (items in review, open inquiries,
pending creator applications, collaborations due for verification, consenting customers due for
follow-up, approved posts for human-operated profiles) and one task per template is created per
assignee, idempotently (`generation_key`). Templates with `only_when_pending` are skipped when the
count is zero.

## 9. Interface language

The interface is Vietnamese by default; English is available from the account menu and on the
sign-in page. The choice is stored in the browser (`localStorage`, key `celie.locale`) and switching
reloads the page.

- `src/lib/i18n.ts`: `t("English source", vars)` looks the English text up in the Vietnamese
  dictionary (`src/i18n/vi/*.ts`) and falls back to English, so English needs no dictionary.
  `tn()` handles counts, `tx()` embeds React nodes, `humanize()` labels enum values
  (`src/i18n/vi/enums.ts`).
- The Worker and the database stay in English. Error messages and validation details from the API
  are translated in the browser when `ApiError` is created (`src/i18n/vi/errors.ts`), and text the
  Worker writes itself (generated daily tasks, seeded task templates, system role names,
  integration status) goes through `tServer()` (`src/i18n/vi/server.ts`). Text typed by staff is
  never translated.
- Dates are day-first in studio time (`05/12/2026 14:30`), numbers use Vietnamese grouping
  (`1.234`), money is VND.
- `npx tsx scripts/i18n-check.ts --leftovers [paths]` lists missing translations and interface text
  that is not wrapped in `t()`; `tests/unit/i18n.test.ts` fails on any of them, on placeholder
  mismatches and on enum values without a Vietnamese label.

## 10. Scheduled work

| Trigger | Work |
|---|---|
| `*/5 * * * *` | Move due `scheduled` content to `publishing`, create publish jobs, enqueue them |
| `5 17 * * *` (00:05 ICT) | Generate today's plan; purge expired sessions and OAuth states; purge webhook payloads older than 30 days; enqueue metrics sync for connected profiles |
| Queue consumer | `publish` (Graph API post), `sync_metrics` (Graph API insights) with retries and a dead-letter queue |

## 11. Build phases

| Phase | Scope | Exit check |
|---|---|---|
| 0 | Docs, ERD, migrations, env templates, folder structure | migrations apply cleanly |
| 1 | Auth, sessions, RBAC, crypto, audit, settings | `tests/integration/auth.test.ts` |
| 2 | Domain APIs for all modules, integrations, cron/queue | `tests/integration/*.test.ts` |
| 3 | React UI for all 17 modules | `npm run typecheck && npm run build` |
| 4 | Seed data, deployment docs | full test suite, local smoke test |
| 5 | Vietnamese interface (English selectable) | `tests/unit/i18n.test.ts`, visual check in both languages |
