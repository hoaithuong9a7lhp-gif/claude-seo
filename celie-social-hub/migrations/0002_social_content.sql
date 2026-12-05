-- Celie Social Hub - social profiles, integrations, media, content, calendar, publishing.

-- Assets obtained through official OAuth (Facebook Pages, Instagram professional accounts).
-- Tokens are AES-GCM encrypted (worker/lib/crypto.ts). Passwords and session cookies are never stored.
CREATE TABLE integration_accounts (
  id                TEXT PRIMARY KEY,
  provider          TEXT NOT NULL CHECK (provider IN ('meta')),
  asset_type        TEXT NOT NULL CHECK (asset_type IN ('facebook_page', 'instagram_business')),
  external_id       TEXT NOT NULL,
  name              TEXT NOT NULL,
  username          TEXT,
  parent_external_id TEXT,                                   -- IG account -> linked Facebook Page id
  token_ciphertext  TEXT NOT NULL,
  scopes            TEXT NOT NULL DEFAULT '[]',
  token_expires_at  TEXT,
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'error')),
  last_error        TEXT,
  connected_by      TEXT REFERENCES users(id),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE (provider, asset_type, external_id)
);

CREATE TABLE oauth_states (
  state           TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider        TEXT NOT NULL,
  redirect_after  TEXT,
  created_at      TEXT NOT NULL,
  expires_at      TEXT NOT NULL
);

CREATE TABLE social_profiles (
  id                      TEXT PRIMARY KEY,
  branch_id               TEXT REFERENCES branches(id),
  platform                TEXT NOT NULL CHECK (platform IN ('facebook_page', 'instagram_business', 'facebook_personal', 'instagram_personal', 'tiktok', 'threads', 'zalo_oa', 'youtube', 'other')),
  display_name            TEXT NOT NULL,
  account_owner           TEXT NOT NULL,
  owner_authorization_at  TEXT,                              -- when the real owner authorized studio management
  profile_url             TEXT,
  account_type            TEXT NOT NULL CHECK (account_type IN ('business', 'creator', 'personal')),
  preferred_language      TEXT NOT NULL DEFAULT 'vi' CHECK (preferred_language IN ('vi', 'en', 'zh')),
  target_community        TEXT,
  assigned_operator_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  connection_method       TEXT NOT NULL DEFAULT 'manual' CHECK (connection_method IN ('manual', 'meta_oauth')),
  connection_status       TEXT NOT NULL DEFAULT 'manual' CHECK (connection_status IN ('manual', 'not_connected', 'connected', 'expired', 'revoked', 'error')),
  integration_account_id  TEXT REFERENCES integration_accounts(id) ON DELETE SET NULL,
  authorized_permissions  TEXT NOT NULL DEFAULT '[]',
  content_schedule        TEXT,                              -- JSON {days:[0-6], times:["HH:MM"], posts_per_week}
  internal_notes          TEXT,
  status                  TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  last_synced_at          TEXT,
  created_by              TEXT REFERENCES users(id),
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
);
CREATE INDEX idx_profiles_platform ON social_profiles(platform);
CREATE INDEX idx_profiles_operator ON social_profiles(assigned_operator_id);

-- Daily metrics. source='meta_insights' only when fetched from the Graph API; 'manual_entry' when an
-- operator copies numbers from the platform's native insights screen.
CREATE TABLE social_metrics (
  id                 TEXT PRIMARY KEY,
  social_profile_id  TEXT NOT NULL REFERENCES social_profiles(id) ON DELETE CASCADE,
  metric_date        TEXT NOT NULL,
  followers          INTEGER,
  reach              INTEGER,
  impressions        INTEGER,
  engagements        INTEGER,
  profile_views      INTEGER,
  source             TEXT NOT NULL CHECK (source IN ('meta_insights', 'manual_entry')),
  recorded_by        TEXT REFERENCES users(id),
  created_at         TEXT NOT NULL,
  UNIQUE (social_profile_id, metric_date, source)
);

CREATE TABLE media_assets (
  id               TEXT PRIMARY KEY,
  branch_id        TEXT REFERENCES branches(id),
  r2_key           TEXT NOT NULL UNIQUE,
  filename         TEXT NOT NULL,
  mime_type        TEXT NOT NULL,
  size_bytes       INTEGER NOT NULL,
  width            INTEGER,
  height           INTEGER,
  alt_text         TEXT,
  caption          TEXT,
  tags             TEXT NOT NULL DEFAULT '[]',
  source           TEXT NOT NULL DEFAULT 'studio' CHECK (source IN ('studio', 'creator', 'customer_submitted', 'stock', 'design')),
  usage_rights     TEXT NOT NULL DEFAULT 'owned' CHECK (usage_rights IN ('owned', 'licensed', 'consent_obtained', 'pending_consent')),
  rights_note      TEXT,
  uploaded_by      TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX idx_media_created ON media_assets(created_at);

CREATE TABLE campaigns (
  id                              TEXT PRIMARY KEY,
  branch_id                       TEXT REFERENCES branches(id),
  name                            TEXT NOT NULL,
  slug                            TEXT NOT NULL UNIQUE,
  description                     TEXT,
  status                          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'ended')),
  starts_at                       TEXT,
  ends_at                         TEXT,
  total_slots                     INTEGER NOT NULL CHECK (total_slots > 0),
  max_service_value               INTEGER NOT NULL CHECK (max_service_value >= 0),
  effective_price                 INTEGER NOT NULL CHECK (effective_price >= 0),
  max_cashback                    INTEGER NOT NULL CHECK (max_cashback >= 0),
  eligibility_criteria            TEXT NOT NULL DEFAULT '{}',
  disclosure_text                 TEXT NOT NULL,
  terms                           TEXT,
  verification_window_days        INTEGER NOT NULL DEFAULT 7 CHECK (verification_window_days BETWEEN 1 AND 60),
  requires_creator_verification   INTEGER NOT NULL DEFAULT 0 CHECK (requires_creator_verification IN (0, 1)),
  referral_enabled                INTEGER NOT NULL DEFAULT 1 CHECK (referral_enabled IN (0, 1)),
  created_by                      TEXT REFERENCES users(id),
  created_at                      TEXT NOT NULL,
  updated_at                      TEXT NOT NULL,
  CHECK (effective_price + max_cashback <= max_service_value)
);

CREATE TABLE content_items (
  id                      TEXT PRIMARY KEY,
  branch_id               TEXT REFERENCES branches(id),
  title                   TEXT NOT NULL,
  pillar                  TEXT NOT NULL CHECK (pillar IN ('local_lifestyle', 'nail_inspiration', 'founder_story', 'campaign', 'customer_education', 'announcement')),
  format                  TEXT NOT NULL DEFAULT 'post' CHECK (format IN ('post', 'reel', 'story', 'carousel', 'article')),
  primary_language        TEXT NOT NULL DEFAULT 'vi' CHECK (primary_language IN ('vi', 'en', 'zh')),
  caption_vi              TEXT,
  caption_en              TEXT,
  caption_zh              TEXT,
  hashtags                TEXT NOT NULL DEFAULT '[]',
  call_to_action          TEXT,
  status                  TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'changes_requested', 'approved', 'scheduled', 'publishing', 'published', 'failed', 'archived')),
  campaign_id             TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  target_profile_ids      TEXT NOT NULL DEFAULT '[]',
  scheduled_at            TEXT,
  published_at            TEXT,
  requires_disclosure     INTEGER NOT NULL DEFAULT 0 CHECK (requires_disclosure IN (0, 1)),
  sponsorship_disclosure  TEXT,
  generation_mode         TEXT CHECK (generation_mode IN ('human', 'template', 'ai')),
  ai_provider             TEXT,
  ai_model                TEXT,
  generation_brief        TEXT,
  duplicate_score         REAL,
  duplicate_of_id         TEXT,
  created_by              TEXT REFERENCES users(id),
  submitted_at            TEXT,
  approved_by             TEXT REFERENCES users(id),
  approved_at             TEXT,
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
);
CREATE INDEX idx_content_status ON content_items(status);
CREATE INDEX idx_content_scheduled ON content_items(scheduled_at);
CREATE INDEX idx_content_campaign ON content_items(campaign_id);

CREATE TABLE content_reviews (
  id          TEXT PRIMARY KEY,
  content_id  TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  reviewer_id TEXT REFERENCES users(id),
  decision    TEXT NOT NULL CHECK (decision IN ('submitted', 'approved', 'changes_requested', 'unapproved')),
  comment     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_reviews_content ON content_reviews(content_id);

CREATE TABLE content_media (
  content_id  TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  media_id    TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (content_id, media_id)
);

-- One row per (content, profile) publication attempt, processed by the queue consumer.
-- Manual (human-operated) profiles get a manual task instead of a job.
CREATE TABLE publish_jobs (
  id                 TEXT PRIMARY KEY,
  content_id         TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  social_profile_id  TEXT NOT NULL REFERENCES social_profiles(id) ON DELETE CASCADE,
  status             TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'blocked')),
  attempts           INTEGER NOT NULL DEFAULT 0,
  external_post_id   TEXT,
  error              TEXT,
  scheduled_for      TEXT NOT NULL,
  started_at         TEXT,
  finished_at        TEXT,
  created_at         TEXT NOT NULL,
  UNIQUE (content_id, social_profile_id)
);

CREATE TABLE calendar_events (
  id          TEXT PRIMARY KEY,
  branch_id   TEXT REFERENCES branches(id),
  title       TEXT NOT NULL,
  event_type  TEXT NOT NULL DEFAULT 'other' CHECK (event_type IN ('shoot', 'launch', 'campaign_milestone', 'holiday', 'meeting', 'other')),
  starts_at   TEXT NOT NULL,
  ends_at     TEXT,
  all_day     INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
  notes       TEXT,
  created_by  TEXT REFERENCES users(id),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_events_starts ON calendar_events(starts_at);

-- Raw webhook deliveries for idempotency and debugging; purged after 30 days by the daily cron.
CREATE TABLE webhook_events (
  id               TEXT PRIMARY KEY,
  provider         TEXT NOT NULL,
  object_type      TEXT,
  payload          TEXT NOT NULL,
  signature_valid  INTEGER NOT NULL CHECK (signature_valid IN (0, 1)),
  processed_at     TEXT,
  error            TEXT,
  received_at      TEXT NOT NULL
);
