# API Specification

Base path: `/api`. JSON over HTTPS. Implemented in `worker/routes/*.ts`; every endpoint below is
covered by the router and most by `tests/integration`.

## Conventions

| Topic | Rule |
|---|---|
| Auth | Session cookie `celie_session` (HttpOnly, Secure, SameSite=Lax) from `POST /auth/login` |
| CSRF | Every non-GET request must send `X-Celie-Client: web`; cross-origin `Origin` is rejected |
| Success | `{ "data": … }`, lists `{ "data": [...], "meta": { "page", "page_size", "total", "total_pages" } }` |
| Errors | `{ "error": { "code", "message", "details"? } }` with HTTP 400 `validation_error`, 401 `unauthenticated`, 403 `forbidden`, 404 `not_found`, 409 `conflict` / `invalid_transition`, 422 `business_rule`, 429 `locked`, 503 `integration_not_configured`, 502 `upstream_error` |
| Pagination | `?page=1&page_size=25` (max 100) |
| Sorting | `?sort=created_at&order=desc` (whitelisted columns per resource) |
| Search | `?q=` (whitelisted text columns; contact details are searched by exact blind index) |
| Dates | ISO-8601 UTC; `?from=&to=` ranges are inclusive |
| Money | integer VND |
| CSV | `GET …/export.csv` with the same filters as the list; formula-injection safe; audited |

Permissions are listed per endpoint (see `shared/permissions.ts`).

## Health & auth

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/health` | public | `{ status, env, time }` |
| POST | `/auth/bootstrap` | public + `BOOTSTRAP_TOKEN` | `{ token, email, password, display_name }` - creates the first owner; 409 once any user exists |
| POST | `/auth/login` | public | `{ email, password }` -> `{ user, permissions }`; 401 invalid, 429 locked |
| POST | `/auth/logout` | session | revokes current session |
| GET | `/auth/me` | session | `{ user, permissions, branch }` |
| POST | `/auth/change-password` | session | `{ current_password, new_password }` (min 12 chars); revokes other sessions |

## Users, roles, branches, settings, audit

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/users` | users:manage - POST returns a one-time temporary password |
| GET / PATCH | `/users/:id` | users:manage (role, branch, status, display name) |
| POST | `/users/:id/reset-password` | users:manage - returns a one-time temporary password, revokes sessions |
| GET | `/permissions` | users:manage - catalog + groups |
| GET / POST | `/roles` | users:manage |
| PATCH / DELETE | `/roles/:id` | users:manage - custom roles only; delete refused while users hold it |
| GET / POST | `/branches` | settings:read / settings:write |
| PATCH | `/branches/:id` | settings:write |
| GET | `/settings` | settings:read - all settings with defaults applied |
| PUT | `/settings/:key` | settings:write - keys: `brand_voice`, `approval`, `business`, `tasks`, `crm` |
| GET | `/audit-logs` | audit:read - filters `actor_user_id, entity_type, entity_id, action, from, to` |
| GET | `/audit-logs/export.csv` | audit:read |
| GET | `/system/encryption` | settings:write - `{ current_key_id, previous_key_configured, outdated, outdated_total }` |
| POST | `/system/encryption/reencrypt` | settings:write - `{ limit? }` -> `{ updated, remaining }`; rewrites values under the current `DATA_ENCRYPTION_KEY` |
| POST | `/system/encryption/reindex` | settings:write - `{ after_id?, limit? }` -> `{ processed, next_after_id }`; recomputes customer lookup hashes after a `BLIND_INDEX_KEY` change |

## Integrations & webhooks

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/integrations/status` | session | `{ meta, ai, storage, queue }` each with `mode: live \| mock \| not_configured` |
| POST | `/integrations/meta/oauth/start` | profiles:connect | `{ redirect_after? }` -> `{ url }` (Facebook Login dialog with `state`); 503 if not configured |
| GET | `/integrations/meta/oauth/callback` | session + valid state | exchanges code, stores encrypted tokens, redirects to `/social-profiles?meta=connected` |
| GET | `/integrations/meta/accounts` | profiles:read | connected Pages / IG accounts (no tokens) |
| DELETE | `/integrations/meta/accounts/:id` | profiles:connect | removes stored token; linked profiles become `revoked` |
| GET | `/webhooks/meta` | public | `hub.challenge` verification with `META_WEBHOOK_VERIFY_TOKEN` |
| POST | `/webhooks/meta` | public, `X-Hub-Signature-256` | Page messages / IG messages -> community inbox |
| GET | `/public/media/:id?exp=&sig=` | signed URL | short-lived media URL for Instagram's fetcher |

## Social profiles

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/social-profiles` | profiles:read | filters `platform, connection_status, assigned_operator_id, preferred_language, status, q` |
| POST | `/social-profiles` | profiles:write | fields per brief; personal platforms forced to `manual` |
| GET / PATCH / DELETE | `/social-profiles/:id` | profiles:read / profiles:write | delete = archive if it has history |
| POST | `/social-profiles/:id/link` | profiles:connect | `{ integration_account_id }` -> `connected` with granted scopes |
| POST | `/social-profiles/:id/unlink` | profiles:connect | |
| POST | `/social-profiles/:id/sync` | profiles:connect | fetch insights via Graph API (503 / 409 when not connected) |
| GET / POST | `/social-profiles/:id/metrics` | profiles:read / profiles:write | POST = manual entry `{ metric_date, followers?, reach?, … }` |
| GET | `/social-profiles/export.csv` | profiles:read | |

## Content AI Studio, calendar, media

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/content` | content:read | filters `status, pillar, campaign_id, primary_language, from, to, q` |
| POST | `/content` | content:write | draft; runs duplicate check |
| GET / PATCH / DELETE | `/content/:id` | content:read / content:write | caption edit on approved item -> back to `draft` |
| POST | `/content/generate` | content:write | `{ pillar, brief, languages[], format, campaign_id?, tone? }` -> `{ mode, provider, model?, captions, hashtags, call_to_action, notes }` |
| POST | `/content/translate` | content:write | `{ text, from, to[] }`; 503 in mock mode |
| POST | `/content/check-duplicates` | content:read | `{ texts[], exclude_id? }` -> matches with scores |
| POST | `/content/:id/submit` | content:write | draft / changes_requested -> in_review |
| POST | `/content/:id/approve` | content:approve | `{ comment? }`; four-eyes rule from settings |
| POST | `/content/:id/request-changes` | content:approve | `{ comment }` (required) |
| POST | `/content/:id/schedule` | content:publish | `{ scheduled_at, profile_ids[] }`; only `approved` |
| POST | `/content/:id/unschedule` | content:publish | |
| POST | `/content/:id/archive` | content:write | |
| GET | `/content/:id/reviews` | content:read | approval history |
| GET | `/content/:id/jobs` | content:read | publish jobs per profile |
| PUT | `/content/:id/media` | content:write | `{ media_ids[] }` ordered |
| GET | `/calendar` | calendar:read | `?from&to` -> `{ content[], events[], campaigns[] }` |
| POST | `/calendar/events` | calendar:write | |
| PATCH / DELETE | `/calendar/events/:id` | calendar:write | |
| GET | `/media` | media:read | filters `source, usage_rights, mime, tag, q` |
| POST | `/media` | media:write | `multipart/form-data` (`file`, `alt_text`, `tags`, `source`, `usage_rights`); 25 MB; images/video only |
| GET / PATCH / DELETE | `/media/:id` | media:read / media:write | |
| GET | `/media/:id/file` | media:read | streams from R2 |

## Community inbox

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/inquiries` | community:read | filters `status, channel, assigned_to, priority, q` |
| POST | `/inquiries` | community:reply | log a phone / walk-in / Zalo inquiry manually |
| GET / PATCH | `/inquiries/:id` | community:read / community:reply | GET includes messages |
| POST | `/inquiries/:id/messages` | community:reply | `{ direction: outbound \| note, body, send_via: manual_log \| meta_api }` - `meta_api` only for Page/IG threads inside the 24 h messaging window; one recipient per call |

## Customers (local & international CRM)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/customers` | customers:read | `customer_type, lead_status, preferred_language, acquisition_source, marketing_consent, area, country, tag, follow_up_due, segment_id, q` |
| POST | `/customers` | customers:write | returns `possible_duplicates` when phone/email hash matches |
| GET | `/customers/:id` | customers:read | includes bookings, enrollments, consent history, referrals |
| PATCH | `/customers/:id` | customers:write | |
| DELETE | `/customers/:id` | customers:delete | erasure: `{ requested_via }`; writes `erasure_log` |
| GET | `/customers/:id/contact` | customers:pii | decrypted contact details (audited) |
| POST | `/customers/:id/consent` | customers:write | `{ action: granted \| withdrawn, channels[], source, evidence? }` |
| GET | `/customers/duplicates` | customers:read | groups by phone hash, email hash, or same normalised name + area |
| POST | `/customers/merge` | customers:write | `{ primary_id, secondary_id }` moves bookings/enrollments/consents/referrals |
| GET | `/customers/export.csv` | customers:export | masked unless `include_contact=1` and `customers:pii` |
| GET / POST | `/segments` | customers:read / customers:write | |
| PATCH / DELETE | `/segments/:id` | customers:write | |
| GET | `/segments/:id/preview` | customers:read | count + first 25 members |

## Creators & collaborations

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET / POST | `/creators` | creators:read / creators:write | filters `status, primary_platform, q` |
| GET / PATCH / DELETE | `/creators/:id` | creators:read / creators:write | |
| POST | `/creators/:id/review` | creators:review | `{ decision: approved \| rejected \| reviewing, notes? }` - approval requires disclosure agreement |
| GET / POST | `/collaborations` | creators:read / creators:write | `{ creator_id, campaign_id?, agreed_deliverables[], agreement_summary }` |
| GET / PATCH | `/collaborations/:id` | creators:read / creators:write | |
| POST | `/collaborations/:id/service-completed` | creators:write | `{ service_date }` -> due date = service date + window |
| POST | `/collaborations/:id/deliverables` | creators:write | `{ links: [{ type, url }] }` |
| POST | `/collaborations/:id/verify` | campaigns:verify | `{ decision: verified \| rejected, disclosure_confirmed, notes }` - verify requires disclosure confirmed |

## Campaigns, enrollments, cashback

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET / POST | `/campaigns` | campaigns:read / campaigns:write | strict eligibility schema - unknown keys rejected (no review requirements possible) |
| GET / PATCH | `/campaigns/:id` | campaigns:read / campaigns:write | economics locked once enrollments exist |
| GET | `/campaigns/:id/stats` | campaigns:read | slots, funnel, cashback totals, referrals |
| POST | `/campaigns/:id/cashback-quote` | campaigns:read | `{ service_value }` |
| POST | `/campaigns/:id/check-eligibility` | campaigns:read | `{ customer_id, referral_code?, service_category? }` |
| GET / POST | `/campaigns/:id/enrollments` | campaigns:read / campaigns:write | POST: eligibility + atomic slot allocation; 422 with checks if ineligible |
| PATCH | `/enrollments/:id` | campaigns:write | notes, creator link |
| POST | `/enrollments/:id/complete-service` | campaigns:write | `{ service_value, booking_id? }` computes cashback |
| POST | `/enrollments/:id/verify` | campaigns:verify | `{ decision: verified \| rejected, notes? }` creates pending payout |
| POST | `/enrollments/:id/cancel` | campaigns:write | |
| GET | `/cashback` | cashback:read | filters `status, campaign_id, q` |
| POST | `/cashback/:id/approve` | cashback:approve | |
| POST | `/cashback/:id/reject` | cashback:approve | `{ reason }` |
| POST | `/cashback/:id/mark-paid` | cashback:pay | `{ method, payment_reference }` - separation of duties: payer must differ from approver |
| GET | `/cashback/export.csv` | cashback:read | |

## Bookings & services

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET / POST | `/bookings` | bookings:read / bookings:write | filters `status, source, from, to, customer_id, technician, q`; overlap warning per technician |
| GET / PATCH / DELETE | `/bookings/:id` | bookings:read / bookings:write | status transitions validated |
| GET | `/bookings/export.csv` | bookings:read | |
| GET / POST | `/services` | bookings:read / bookings:write | |
| PATCH | `/services/:id` | bookings:write | |

## Daily tasks

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/tasks` | tasks:read | `?date=YYYY-MM-DD&assigned_to=me\|<id>&status&category` |
| POST | `/tasks` | tasks:write | ad-hoc task |
| PATCH | `/tasks/:id` | tasks:write | status / notes / reassign (assignee or tasks:manage) |
| POST | `/tasks/generate` | tasks:manage | `{ date? }` idempotent |
| GET / POST | `/task-templates` | tasks:read / tasks:manage | |
| PATCH / DELETE | `/task-templates/:id` | tasks:manage | |

## Dashboard & analytics

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/dashboard` | dashboard:view | KPIs, today's tasks, upcoming bookings, pipeline, campaign progress |
| GET | `/analytics/overview` | analytics:read | `?from&to` acquisition by week/source/type/language, lead funnel |
| GET | `/analytics/campaigns` | analytics:read | per campaign funnel, cashback, referral leaderboard |
| GET | `/analytics/content` | analytics:read | status / pillar / language mix, approval lead time |
| GET | `/analytics/social` | analytics:read | metrics series per profile, labelled by source (`meta_insights` / `manual_entry`) |
