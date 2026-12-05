# Security, privacy and platform compliance

This document explains what the hub protects, how it protects it, and the platform and marketing
rules that are built into the code, so that staff and reviewers can check them. Each rule names the
place that enforces it.

## 1. Platform rules (non-negotiable)

| Rule | How the hub enforces it |
|---|---|
| Official APIs only; no passwords or session cookies | The only account connection is Meta OAuth (`worker/routes/integrations.ts`). No table has a column for an account password or cookie. Tokens are stored encrypted (`integration_accounts.token_ciphertext`). |
| No automation of personal profiles | Personal Facebook/Instagram profiles are not API-capable platforms, so they can never be connected, and adding one requires recording when the owner authorised the studio (`worker/routes/profiles.ts`). Scheduling for them, and for any profile not connected through OAuth, creates a **manual posting task** for a named person instead of a publish job (`worker/routes/content.ts`). |
| Human approval before publishing | Content moves `draft -> in_review -> approved -> scheduled`; only `approved` items can be scheduled and the approver is recorded. Editing a caption after approval revokes the approval and cancels pending posting tasks and jobs. The four-eyes rule (`approval.require_distinct_approver`, on by default) stops authors approving their own content. |
| No friend requests, scraping, bulk or unsolicited messages | No such endpoints exist. Inbox replies are one at a time, to an existing conversation, inside Meta's 24-hour window (`worker/domain/community.ts`). Follow-up tasks list only customers with recorded marketing consent, and the person sends each message by hand. |
| No fake accounts, CAPTCHA/checkpoint bypass, fingerprinting or anti-detection | None of this exists in the code base; Graph API calls are plain server-side HTTPS requests identified by the app. |
| Mock and live are never confused | `GET /api/integrations/status` reports `live`, `mock` or `not_configured`. Without Meta credentials, connect/publish/sync return HTTP 503; nothing is marked published or sent. A publish job succeeds only when the Graph API returns a post id. Without an AI key, drafts are labelled "Template draft - not AI" and translation is refused rather than faked. |

## 2. Campaign and review rules

- **No incentivised reviews.** Campaign criteria use a strict schema that rejects unknown keys, and
  any key or deliverable mentioning reviews or ratings is refused (`shared/campaign.ts`,
  `findReviewRequirements`). Cashback never depends on a Google review, a rating or a post.
- **Sponsorship disclosure.** A campaign cannot be activated without disclosure text. Campaign
  content and creator collaborations carry `requires_disclosure` / `disclosure_required`, and a
  collaboration cannot be verified until a person confirms the disclosure is visible.
- **Manual verification and payment.** A payout is created only when a person verifies an
  enrollment. Approval needs `cashback:approve`; recording payment needs `cashback:pay`, and the
  person who approved a payout can never record its payment (separation of duties, enforced in
  `worker/routes/cashback.ts` regardless of role). The hub never moves money.
- **Fixed economics.** Cashback = min(service value, max service value) - effective price, capped at
  the maximum cashback (300,000 / 68,000 / 232,000 VND for *The First Celie Girls*). Economics are
  locked once anyone enrols; slots are allocated atomically.

## 3. Authentication and sessions

- Passwords: PBKDF2-SHA256, 100,000 iterations, random salt; policy of 12+ characters, not
  containing the person's name or email. New and reset accounts get a one-time temporary password
  and must change it at first sign-in.
- Lockout: 5 failed attempts lock the account for 15 minutes.
- Sessions: 32-byte random token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` on HTTPS); only
  its SHA-256 is stored. Sliding expiry (`SESSION_TTL_HOURS`). Logout, password change, password reset
  and disabling a user revoke sessions.
- CSRF: every non-GET request must carry `X-Celie-Client: web`, and cross-origin `Origin` headers
  are rejected. Meta webhooks are exempt and verified by `X-Hub-Signature-256` instead.
- Headers: `X-Frame-Options: DENY`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy`, and `Cache-Control: no-store` on API responses.
- First owner: `POST /api/auth/bootstrap` with `BOOTSTRAP_TOKEN`, refused once any user exists.
  Delete the secret afterwards.

## 4. Roles and permissions

Seven system roles resolve their permissions from `shared/permissions.ts`; owners can add custom
roles. The defaults follow least privilege:

| Role | Typical access |
|---|---|
| Owner, Admin | Everything, including users, settings and the audit log |
| Marketing manager | Content approval, campaigns, creators, CRM, cashback approval (not payment, users, settings or erasure) |
| Content creator | Drafts, media, calendar, tasks; cannot approve content or see customer records |
| Community operator | Inbox replies, CRM entry (including contact details), creators, campaign enrolment, bookings, daily tasks; no cashback approval or payment |
| Finance | Records cashback payments; read-only campaigns, customers and bookings; cannot approve cashback |
| Analyst | Read-only access to the modules and analytics; cannot reveal contact details |

Revealing a customer's full phone or email needs `customers:pii` and is written to the audit log.
Users assigned to a branch see only that branch's records plus brand-wide ones.

## 5. Personal data

| Data | Protection |
|---|---|
| Customer phone, email, Zalo, private notes | AES-256-GCM, stored as `v1.<key id>.<iv>.<ciphertext>` |
| Duplicate detection on phone / email | HMAC-SHA256 blind index (`BLIND_INDEX_KEY`); lists show masked hints only |
| Creator contact and payout details, payout references, OAuth tokens | AES-256-GCM |
| Audit metadata | Contact details, tokens, passwords and message bodies are scrubbed before storage |
| Webhook payloads | Kept 30 days for troubleshooting, then purged by the nightly cron |

- **Consent.** `customers.marketing_consent` is the current state and `consent_events` the
  append-only history (who recorded it, channels, source, evidence). Withdrawal takes effect
  immediately: the customer drops out of follow-up tasks and of any segment filtered on consent.
- **Minimisation.** Only the area a customer chooses to share is stored (no addresses or location
  tracking). Creators' follower counts are entered by hand and labelled as self-reported or checked.
- **Erasure.** `POST /api/customers/:id/erase` (`customers:delete`) removes the customer and
  dependent rows and writes an `erasure_log` entry with only a keyed hash. Exports (`*.csv`) need an
  explicit permission, are formula-injection safe and are audited.
- **Demo data** is fictional, tagged `demo`, uses `example.*` addresses and is refused in production.

## 6. Key rotation

| Secret | Rotation |
|---|---|
| `DATA_ENCRYPTION_KEY` | 1. Set the old value as `DATA_ENCRYPTION_KEY_PREVIOUS` and a new value as `DATA_ENCRYPTION_KEY`, then deploy. New writes use the new key; old values still decrypt. 2. **Settings -> Integrations -> Data encryption keys -> Re-encrypt** (or `POST /api/system/encryption/reencrypt` until `remaining` is 0). 3. When the status shows every value on the current key, delete `DATA_ENCRYPTION_KEY_PREVIOUS`. |
| `BLIND_INDEX_KEY` | Change the secret, deploy, then immediately run **Rebuild lookup indexes** (`POST /api/system/encryption/reindex`, cursor-based). Duplicate checks may miss matches until it finishes. |
| `MEDIA_URL_SIGNING_KEY` | Replace at any time; signed media URLs are short-lived. |
| `META_APP_SECRET` | Reset in the Meta dashboard and update the secret; webhooks fail verification until both match. |
| `BOOTSTRAP_TOKEN` | Delete after the first owner exists. |

Rotation actions need `settings:write` and are recorded in the audit log (`system.reencrypted`,
`system.reindexed`). Losing `DATA_ENCRYPTION_KEY` makes encrypted fields unrecoverable: keep a copy
in the studio's password manager, never in the repository.

## 7. Audit log

Sign-ins and failures, contact reveals, consent changes, content decisions, publishing, campaign and
cashback actions, user and role changes, settings, integrations, exports and key rotation are written
to `audit_logs` with actor, IP and user agent. The hub offers no way to edit or delete entries;
`audit:read` can search and export them.

## 8. Reporting a vulnerability

Report suspected vulnerabilities privately to the studio owner or the maintainer of this repository
rather than in a public issue. Include steps to reproduce and the affected endpoint. Do not test
against production data.
