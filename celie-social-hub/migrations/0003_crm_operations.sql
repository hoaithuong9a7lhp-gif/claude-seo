-- Celie Social Hub - CRM, creators, campaign enrollment, cashback, bookings, community inbox, daily tasks.

-- Customer records are entered manually or voluntarily submitted. Contact details are encrypted
-- (*_enc) and indexed with keyed HMAC blind indexes (*_hash) for deduplication.
CREATE TABLE customers (
  id                       TEXT PRIMARY KEY,
  branch_id                TEXT REFERENCES branches(id),
  customer_type            TEXT NOT NULL CHECK (customer_type IN ('local', 'international')),
  display_name             TEXT NOT NULL,
  phone_enc                TEXT,
  phone_hash               TEXT,
  phone_hint               TEXT,                    -- masked, e.g. "***-***-4821"
  email_enc                TEXT,
  email_hash               TEXT,
  email_hint               TEXT,                    -- masked, e.g. "l***@gmail.com"
  zalo_enc                 TEXT,
  social_handle            TEXT,                    -- public handle the customer chose to share
  preferred_language       TEXT NOT NULL DEFAULT 'vi' CHECK (preferred_language IN ('vi', 'en', 'zh', 'ko', 'ja', 'other')),
  self_reported_area       TEXT,
  country                  TEXT,                    -- international customers: country of residence (ISO-3166 alpha-2)
  stay_start               TEXT,                    -- international customers: visit window
  stay_end                 TEXT,
  acquisition_source       TEXT NOT NULL DEFAULT 'other' CHECK (acquisition_source IN ('walk_in', 'facebook', 'instagram', 'tiktok', 'zalo', 'google_maps', 'referral', 'creator', 'website', 'event', 'hotel_partner', 'other')),
  acquisition_detail       TEXT,
  preferences              TEXT NOT NULL DEFAULT '{}',
  tags                     TEXT NOT NULL DEFAULT '[]',
  marketing_consent        INTEGER NOT NULL DEFAULT 0 CHECK (marketing_consent IN (0, 1)),
  consent_channels         TEXT NOT NULL DEFAULT '[]',
  consent_updated_at       TEXT,
  lead_status              TEXT NOT NULL DEFAULT 'new' CHECK (lead_status IN ('new', 'contacted', 'interested', 'booked', 'customer', 'vip', 'inactive', 'lost')),
  referral_code            TEXT NOT NULL UNIQUE,
  referred_by_customer_id  TEXT REFERENCES customers(id) ON DELETE SET NULL,
  data_source              TEXT NOT NULL DEFAULT 'manual_entry' CHECK (data_source IN ('manual_entry', 'self_submitted_form', 'walk_in', 'csv_import')),
  next_follow_up_at        TEXT,
  last_contacted_at        TEXT,
  notes_enc                TEXT,
  created_by               TEXT REFERENCES users(id),
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL
);
CREATE INDEX idx_customers_type ON customers(customer_type);
CREATE INDEX idx_customers_phone_hash ON customers(phone_hash);
CREATE INDEX idx_customers_email_hash ON customers(email_hash);
CREATE INDEX idx_customers_status ON customers(lead_status);
CREATE INDEX idx_customers_followup ON customers(next_follow_up_at);

CREATE TABLE consent_events (
  id           TEXT PRIMARY KEY,
  customer_id  TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  action       TEXT NOT NULL CHECK (action IN ('granted', 'withdrawn', 'updated')),
  channels     TEXT NOT NULL DEFAULT '[]',
  source       TEXT NOT NULL CHECK (source IN ('in_person', 'web_form', 'direct_message', 'phone', 'email', 'admin_correction')),
  evidence     TEXT,
  recorded_by  TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL
);
CREATE INDEX idx_consent_customer ON consent_events(customer_id);

CREATE TABLE customer_segments (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  description    TEXT,
  customer_type  TEXT CHECK (customer_type IN ('local', 'international')),
  filters        TEXT NOT NULL DEFAULT '{}',
  created_by     TEXT REFERENCES users(id),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE TABLE services (
  id            TEXT PRIMARY KEY,
  branch_id     TEXT REFERENCES branches(id),
  name          TEXT NOT NULL,
  name_en       TEXT,
  category      TEXT NOT NULL CHECK (category IN ('manicure', 'pedicure', 'gel', 'extensions', 'nail_art', 'care', 'other')),
  duration_min  INTEGER NOT NULL CHECK (duration_min > 0),
  price         INTEGER NOT NULL CHECK (price >= 0),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE creators (
  id                     TEXT PRIMARY KEY,
  branch_id              TEXT REFERENCES branches(id),
  display_name           TEXT NOT NULL,
  primary_platform       TEXT NOT NULL CHECK (primary_platform IN ('instagram', 'tiktok', 'facebook', 'threads', 'youtube', 'blog', 'other')),
  handle                 TEXT NOT NULL,
  profile_url            TEXT,
  follower_count         INTEGER,
  follower_count_source  TEXT NOT NULL DEFAULT 'self_reported' CHECK (follower_count_source IN ('self_reported', 'manual_check', 'verified_api')),
  audience_area          TEXT,
  languages              TEXT NOT NULL DEFAULT '[]',
  niches                 TEXT NOT NULL DEFAULT '[]',
  contact_enc            TEXT,
  contact_hint           TEXT,
  status                 TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied', 'reviewing', 'approved', 'rejected', 'active', 'paused', 'ended')),
  application_notes      TEXT,
  review_notes           TEXT,
  reviewed_by            TEXT REFERENCES users(id),
  reviewed_at            TEXT,
  disclosure_agreed      INTEGER NOT NULL DEFAULT 0 CHECK (disclosure_agreed IN (0, 1)),
  disclosure_agreed_at   TEXT,
  payout_details_enc     TEXT,
  customer_id            TEXT REFERENCES customers(id) ON DELETE SET NULL,
  created_by             TEXT REFERENCES users(id),
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  UNIQUE (primary_platform, handle)
);
CREATE INDEX idx_creators_status ON creators(status);

CREATE TABLE campaign_enrollments (
  id                   TEXT PRIMARY KEY,
  campaign_id          TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  customer_id          TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  creator_id           TEXT REFERENCES creators(id) ON DELETE SET NULL,
  booking_id           TEXT,
  status               TEXT NOT NULL DEFAULT 'enrolled' CHECK (status IN ('enrolled', 'service_completed', 'pending_verification', 'verified', 'rejected', 'cashback_approved', 'cashback_paid', 'cancelled')),
  slot_number          INTEGER NOT NULL,
  eligibility_results  TEXT NOT NULL DEFAULT '[]',
  service_value        INTEGER,
  cashback_amount      INTEGER,
  referral_code_used   TEXT,
  referrer_customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  verified_by          TEXT REFERENCES users(id),
  verified_at          TEXT,
  notes                TEXT,
  enrolled_by          TEXT REFERENCES users(id),
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  UNIQUE (campaign_id, customer_id),
  UNIQUE (campaign_id, slot_number)
);
CREATE INDEX idx_enrollments_campaign ON campaign_enrollments(campaign_id, status);

-- Separately agreed creator collaborations. Deliverables must be verified (manually) within the
-- campaign's verification window (default 7 days) after the service date.
CREATE TABLE creator_collaborations (
  id                    TEXT PRIMARY KEY,
  creator_id            TEXT NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  campaign_id           TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  enrollment_id         TEXT REFERENCES campaign_enrollments(id) ON DELETE SET NULL,
  agreed_deliverables   TEXT NOT NULL DEFAULT '[]',
  agreement_summary     TEXT,
  agreed_at             TEXT NOT NULL,
  service_date          TEXT,
  verification_due_at   TEXT,
  status                TEXT NOT NULL DEFAULT 'agreed' CHECK (status IN ('agreed', 'service_completed', 'submitted', 'verified', 'rejected', 'cancelled')),
  disclosure_required   INTEGER NOT NULL DEFAULT 1 CHECK (disclosure_required IN (0, 1)),
  disclosure_confirmed  INTEGER NOT NULL DEFAULT 0 CHECK (disclosure_confirmed IN (0, 1)),
  deliverable_links     TEXT NOT NULL DEFAULT '[]',
  verified_by           TEXT REFERENCES users(id),
  verified_at           TEXT,
  verification_notes    TEXT,
  created_by            TEXT REFERENCES users(id),
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX idx_collab_status ON creator_collaborations(status, verification_due_at);

CREATE TABLE cashback_payouts (
  id                     TEXT PRIMARY KEY,
  enrollment_id          TEXT NOT NULL UNIQUE REFERENCES campaign_enrollments(id) ON DELETE CASCADE,
  campaign_id            TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  customer_id            TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  amount                 INTEGER NOT NULL CHECK (amount >= 0),
  status                 TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected', 'cancelled')),
  method                 TEXT CHECK (method IN ('bank_transfer', 'momo', 'zalopay', 'cash', 'other')),
  payment_reference_enc  TEXT,
  approved_by            TEXT REFERENCES users(id),
  approved_at            TEXT,
  paid_by                TEXT REFERENCES users(id),
  paid_at                TEXT,
  rejection_reason       TEXT,
  notes                  TEXT,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL
);
CREATE INDEX idx_cashback_status ON cashback_payouts(status);

CREATE TABLE referrals (
  id                     TEXT PRIMARY KEY,
  campaign_id            TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  referrer_customer_id   TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  referred_customer_id   TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  referral_code          TEXT NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'qualified', 'void')),
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  UNIQUE (referred_customer_id, campaign_id)
);
CREATE INDEX idx_referrals_referrer ON referrals(referrer_customer_id);

CREATE TABLE bookings (
  id                      TEXT PRIMARY KEY,
  branch_id               TEXT REFERENCES branches(id),
  customer_id             TEXT REFERENCES customers(id) ON DELETE SET NULL,
  service_id              TEXT REFERENCES services(id) ON DELETE SET NULL,
  service_name            TEXT NOT NULL,
  scheduled_at            TEXT NOT NULL,
  duration_min            INTEGER NOT NULL DEFAULT 60 CHECK (duration_min > 0),
  technician              TEXT,
  status                  TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'completed', 'cancelled', 'no_show')),
  source                  TEXT NOT NULL DEFAULT 'other' CHECK (source IN ('walk_in', 'phone', 'facebook', 'instagram', 'zalo', 'website', 'referral', 'creator', 'other')),
  price_quoted            INTEGER,
  price_final             INTEGER,
  campaign_enrollment_id  TEXT REFERENCES campaign_enrollments(id) ON DELETE SET NULL,
  notes                   TEXT,
  created_by              TEXT REFERENCES users(id),
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
);
CREATE INDEX idx_bookings_scheduled ON bookings(scheduled_at);
CREATE INDEX idx_bookings_customer ON bookings(customer_id);

-- Community inbox: inbound inquiries from Pages/IG (via official webhooks) or logged manually.
CREATE TABLE inquiries (
  id                  TEXT PRIMARY KEY,
  branch_id           TEXT REFERENCES branches(id),
  channel             TEXT NOT NULL CHECK (channel IN ('facebook_page', 'instagram', 'zalo', 'website', 'phone', 'walk_in', 'email', 'other')),
  social_profile_id   TEXT REFERENCES social_profiles(id) ON DELETE SET NULL,
  external_thread_id  TEXT,
  external_user_id    TEXT,
  customer_id         TEXT REFERENCES customers(id) ON DELETE SET NULL,
  contact_name        TEXT NOT NULL,
  subject             TEXT,
  status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'pending', 'resolved', 'spam')),
  priority            TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  language            TEXT CHECK (language IN ('vi', 'en', 'zh', 'ko', 'ja', 'other')),
  assigned_to         TEXT REFERENCES users(id) ON DELETE SET NULL,
  last_message_at     TEXT,
  last_inbound_at     TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE INDEX idx_inquiries_status ON inquiries(status, last_message_at);
CREATE UNIQUE INDEX idx_inquiries_thread ON inquiries(channel, external_thread_id) WHERE external_thread_id IS NOT NULL;

CREATE TABLE inquiry_messages (
  id                   TEXT PRIMARY KEY,
  inquiry_id           TEXT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  direction            TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound', 'note')),
  body                 TEXT NOT NULL,
  author_user_id       TEXT REFERENCES users(id),
  delivery             TEXT NOT NULL CHECK (delivery IN ('webhook', 'logged_manual', 'meta_api', 'internal')),
  delivery_status      TEXT NOT NULL DEFAULT 'n/a' CHECK (delivery_status IN ('n/a', 'sent', 'failed')),
  external_message_id  TEXT,
  error                TEXT,
  created_at           TEXT NOT NULL
);
CREATE INDEX idx_messages_inquiry ON inquiry_messages(inquiry_id, created_at);
CREATE UNIQUE INDEX idx_messages_external ON inquiry_messages(external_message_id) WHERE external_message_id IS NOT NULL;

-- Daily work plans. Templates are configurable; tasks are generated by cron or on demand.
CREATE TABLE task_templates (
  id                TEXT PRIMARY KEY,
  title             TEXT NOT NULL,
  description       TEXT,
  category          TEXT NOT NULL CHECK (category IN ('draft_content', 'review_content', 'respond_inquiries', 'review_creators', 'update_customers', 'follow_up_customers', 'verify_deliverables', 'review_performance', 'manual_posting', 'other')),
  recurrence        TEXT NOT NULL DEFAULT 'daily' CHECK (recurrence IN ('daily', 'weekdays', 'weekly')),
  weekday           INTEGER CHECK (weekday BETWEEN 0 AND 6),
  assignee_role_id  TEXT REFERENCES roles(id) ON DELETE SET NULL,
  assignee_user_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_count      INTEGER,
  only_when_pending INTEGER NOT NULL DEFAULT 1 CHECK (only_when_pending IN (0, 1)),
  priority          TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  enabled           INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  sort_order        INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE TABLE daily_tasks (
  id                   TEXT PRIMARY KEY,
  branch_id            TEXT REFERENCES branches(id),
  task_date            TEXT NOT NULL,
  template_id          TEXT REFERENCES task_templates(id) ON DELETE SET NULL,
  generation_key       TEXT UNIQUE,
  title                TEXT NOT NULL,
  description          TEXT,
  category             TEXT NOT NULL,
  assigned_to          TEXT REFERENCES users(id) ON DELETE SET NULL,
  status               TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done', 'skipped')),
  priority             TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  related_entity_type  TEXT,
  related_entity_id    TEXT,
  related_count        INTEGER,
  link_path            TEXT,
  human_only           INTEGER NOT NULL DEFAULT 1 CHECK (human_only IN (0, 1)),
  generated_by         TEXT NOT NULL DEFAULT 'user' CHECK (generated_by IN ('cron', 'manual_generate', 'user')),
  completed_at         TEXT,
  completed_by         TEXT REFERENCES users(id),
  notes                TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX idx_tasks_date ON daily_tasks(task_date, assigned_to);

INSERT INTO task_templates (id, title, description, category, recurrence, weekday, assignee_role_id, target_count, only_when_pending, priority, sort_order, created_at, updated_at) VALUES
  ('tt_draft',     'Draft content for upcoming posts',          'Draft captions in the brand voice. AI/template drafts must still go through human approval.', 'draft_content',       'weekdays', NULL, 'content_creator',    2,    0, 'normal', 10, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('tt_review',    'Review and approve content',                'Approve or request changes for items waiting in review.',                                  'review_content',      'daily',    NULL, 'marketing_manager',  NULL, 1, 'high',   20, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('tt_inbox',     'Respond to incoming customer inquiries',    'Reply personally to each open inquiry. One-to-one replies only; no bulk messages.',        'respond_inquiries',   'daily',    NULL, 'community_operator', NULL, 1, 'high',   30, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('tt_creators',  'Review creator applications',               'Review applications on merit; confirm the creator accepts sponsorship disclosure.',        'review_creators',     'weekdays', NULL, 'marketing_manager',  NULL, 1, 'normal', 40, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('tt_records',   'Update customer records',                   'Complete new lead records from today''s conversations and bookings.',                     'update_customers',    'daily',    NULL, 'community_operator', NULL, 1, 'normal', 50, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('tt_followup',  'Follow up with consenting customers',       'Only customers with active marketing consent on the chosen channel.',                     'follow_up_customers', 'weekdays', NULL, 'community_operator', NULL, 1, 'normal', 60, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('tt_verify',    'Verify campaign deliverables',              'Check creator posts for agreed deliverables and clear sponsorship disclosure.',           'verify_deliverables', 'daily',    NULL, 'marketing_manager',  NULL, 1, 'high',   70, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('tt_manual',    'Post manually on human-operated profiles',  'Personal profiles are never automated: publish these approved posts by hand.',            'manual_posting',      'daily',    NULL, 'community_operator', NULL, 1, 'normal', 80, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('tt_perf',      'Review marketing performance',              'Weekly review of acquisition, campaign slots, cashback and content performance.',         'review_performance',  'weekly',   1,    'marketing_manager',  NULL, 0, 'normal', 90, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
