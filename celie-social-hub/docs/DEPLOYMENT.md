# Deployment

CELIE SOCIAL HUB is one Cloudflare Worker that serves the API (`/api/*`) and the built React app,
with D1 (database), R2 (media), Queues (background jobs) and two cron triggers. This guide covers
local development, a staging environment with demo data, and production.

| Environment | `wrangler` flag | Database | Demo data |
|---|---|---|---|
| Local | none (`--local`) | local D1 under `.wrangler/` | yes: `npm run db:seed:local` |
| Staging | `--env staging` | `celie-hub-staging` | allowed: `npm run db:seed:sql` |
| Production | `--env production` | `celie-hub` | never (the seeder refuses `APP_ENV=production`) |

## 1. Prerequisites

- Node.js 22.13 or later (the test suite uses the built-in `node:sqlite`).
- A Cloudflare account. Log in once with `npx wrangler login`.
- For live social integration: a Meta developer app (see section 6). Everything else works without it.
- For AI-assisted captions: an Anthropic API key (optional; without it the studio uses labelled
  offline templates).

```bash
cd celie-social-hub
npm install
```

## 2. Local development

```bash
npm run keys:generate -- --write   # creates .dev.vars with fresh keys (git-ignored, mode 600)
npm run db:migrate:local           # applies migrations/ to the local D1
npm run build                      # wrangler needs dist/client to exist
npm run db:seed:local              # optional: fictional demo data; prints staff passwords once
```

Run the Worker and the Vite dev server in two terminals:

```bash
npm run dev:api    # Worker + API on http://127.0.0.1:8787
npm run dev        # UI with hot reload on http://localhost:5173 (proxies /api to 8787)
```

Or serve the production build from the Worker alone: `npm run preview` (http://127.0.0.1:8787).
After rebuilding the UI while `wrangler dev` is running, restart `wrangler dev`.

**Signing in.** With demo data, use any printed account (for example `owner@celie.demo`); each one
must choose a new password at first sign-in. Without demo data, create the first owner with the
one-time bootstrap endpoint (refused once any user exists):

```bash
curl -X POST http://127.0.0.1:8787/api/auth/bootstrap \
  -H 'content-type: application/json' -H 'x-celie-client: web' \
  -d '{"token":"<BOOTSTRAP_TOKEN from .dev.vars>","email":"you@example.com","display_name":"Your name","password":"<12+ characters>"}'
```

Then add the rest of the team from **Users & Roles**; each person gets a temporary password that is
shown once.

**Reset the local database:** stop `wrangler dev`, delete `.wrangler/state/v3/d1`, then run
`npm run db:migrate:local` (and `npm run db:seed:local` if you want demo data again). The seed SQL
only loads into a freshly migrated database.

## 3. Checks before every deploy

```bash
npm run typecheck   # app, worker and tests
npm test            # unit + integration tests (real router, real migrations, in-memory D1)
npm run build
```

## 4. Create the Cloudflare resources

Run once per environment. Shown for production; for staging use the `-staging` names that
`wrangler.toml` lists under `[env.staging]`.

```bash
npx wrangler d1 create celie-hub                 # copy the printed database_id into wrangler.toml
npx wrangler r2 bucket create celie-hub-media
npx wrangler queues create celie-hub-jobs
npx wrangler queues create celie-hub-jobs-dlq
```

Put each `database_id` in the matching `[[env.<name>.d1_databases]]` block. Keep staging and
production on different databases, buckets and queues: the top-level (development) block and
`[env.production]` both name `celie-hub`, so never run `--remote` commands without `--env`.

If your Cloudflare plan does not include Queues, delete the `queues` blocks for that environment.
The hub detects the missing `JOBS` binding and runs publishing inside the five-minute cron instead.

## 5. Secrets and variables

Generate a separate key set for each environment (`npm run keys:generate`), then:

```bash
npx wrangler secret put DATA_ENCRYPTION_KEY   --env production
npx wrangler secret put BLIND_INDEX_KEY       --env production
npx wrangler secret put MEDIA_URL_SIGNING_KEY --env production
npx wrangler secret put BOOTSTRAP_TOKEN       --env production   # delete after the first owner exists
# Optional live integrations:
npx wrangler secret put META_APP_ID               --env production
npx wrangler secret put META_APP_SECRET           --env production
npx wrangler secret put META_WEBHOOK_VERIFY_TOKEN --env production
npx wrangler secret put ANTHROPIC_API_KEY         --env production
```

Non-secret settings live in `wrangler.toml` under `[env.<name>.vars]`:

| Variable | Meaning |
|---|---|
| `APP_ENV` | `development`, `staging` or `production` (shown in the top bar; production blocks demo data) |
| `APP_BASE_URL` | Public origin of the hub; used for the Meta OAuth callback and signed media URLs |
| `META_GRAPH_VERSION` | Graph API version, e.g. `v23.0` |
| `AI_PROVIDER` | `anthropic` for AI-assisted drafts, `template` for offline templates only |
| `AI_MODEL` | Model used when `AI_PROVIDER = "anthropic"` |
| `SESSION_TTL_HOURS` | Sliding session lifetime (default 12) |

`DATA_ENCRYPTION_KEY` and `BLIND_INDEX_KEY` cannot be changed casually: existing ciphertexts and
lookup indexes depend on them. See [SECURITY.md](SECURITY.md#key-rotation) before rotating.

## 6. Meta (Facebook Pages and Instagram) - optional

The hub uses Facebook Login for Business and the Graph API only. It never asks for, stores or uses
an account password or session cookie, and it does not connect personal profiles.

1. In the Meta developer dashboard create a **Business** app and add *Facebook Login for Business*,
   *Messenger* and *Instagram* (Instagram API with Facebook Login).
2. Valid OAuth redirect URI: `<APP_BASE_URL>/api/integrations/meta/oauth/callback`.
3. Webhooks: callback URL `<APP_BASE_URL>/api/webhooks/meta`, verify token =
   `META_WEBHOOK_VERIFY_TOKEN`; subscribe the Page to `messages` and the Instagram account to
   `messages`. Payloads are checked against `X-Hub-Signature-256`.
4. Requested permissions: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`,
   `pages_messaging`, `read_insights`, `instagram_basic`, `instagram_content_publish`,
   `instagram_manage_messages`, `instagram_manage_insights`, `business_management`. Until Meta's
   App Review approves them, only people with a role on the app can connect.
5. Set the three `META_*` secrets. **Settings -> Integrations** then shows *Meta - Live*, and
   **Social profiles -> Connect** starts the OAuth flow. The connected account's tokens are stored
   encrypted; disconnecting deletes them.

Instagram publishing fetches media from a short-lived signed URL, so `MEDIA_URL_SIGNING_KEY` and a
public `APP_BASE_URL` are required for Instagram posts.

## 7. Staging with demo data

```bash
npx wrangler d1 migrations apply celie-hub-staging --env staging --remote
# Export staging's own keys so encrypted demo fields decrypt in the staging Worker:
export DATA_ENCRYPTION_KEY=... BLIND_INDEX_KEY=... SEED_APP_ENV=staging
npm run db:seed:sql                                   # writes seed-output.sql (git-ignored)
npx wrangler d1 execute celie-hub-staging --env staging --remote --file seed-output.sql
npm run build && npx wrangler deploy --env staging
```

Delete `seed-output.sql` afterwards (it holds password hashes). Every demo customer carries the
`demo` tag, uses an `example.com/.org/.net` address and has no phone number.

## 8. Production

```bash
npx wrangler d1 migrations apply celie-hub --env production --remote
npm run build && npx wrangler deploy --env production
```

1. Create the first owner with `POST /api/auth/bootstrap` (section 2, against `APP_BASE_URL`), then
   remove the token: `npx wrangler secret delete BOOTSTRAP_TOKEN --env production`.
2. Sign in, fill in **Settings -> Studio** and **Brand voice**, review **Approval** thresholds, and
   create staff accounts with the least-privileged role that fits each person.
3. Activate *The First Celie Girls* from **Campaigns** when its dates, slots and terms are final.
   Economics lock once the first customer enrols.

Put the hub behind a custom domain (Workers -> Settings -> Domains & Routes) and consider
Cloudflare Access in front of it for an additional staff-only gate.

## 9. Scheduled work and monitoring

| Cron (UTC) | Work |
|---|---|
| `*/5 * * * *` | Dispatch due scheduled posts to API-connected profiles; purge expired OAuth states |
| `5 17 * * *` (00:05 in Ho Chi Minh City) | Generate the day's task plan; enqueue metrics sync for connected profiles; purge expired sessions and webhook payloads older than 30 days |

- Logs: `npx wrangler tail --env production` (Workers observability is enabled in `wrangler.toml`).
- Failed publish jobs appear in the Content Studio as *Failed* with the Graph API error; nothing is
  ever marked published without a post id from Meta. Messages that exhaust retries go to the
  `celie-hub-jobs-dlq` queue.
- Back up D1 with Time Travel (`npx wrangler d1 time-travel info celie-hub --env production`) or a
  scheduled `npx wrangler d1 export`. Treat exports as confidential: they contain encrypted
  personal data and password hashes.

## 10. Migrations

Add a new numbered file in `migrations/`, run `npm test` (the integration tests apply every
migration), then apply it to staging before production with `wrangler d1 migrations apply`.
Never edit a migration that has already run in any shared environment.
