-- SceneFinder schema (Cloudflare D1 / SQLite)
-- Conventions: every table has created_at/updated_at where rows are mutable;
-- every externally-sourced fact carries data_source (+ last_verified where it can go stale).
PRAGMA foreign_keys = ON;

CREATE TABLE genres (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'genre' CHECK (kind IN ('genre','mood')),
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE movies (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,                 -- canonical: title-year
  title TEXT NOT NULL,
  year INTEGER NOT NULL CHECK (year BETWEEN 1888 AND 2100),
  runtime_min INTEGER CHECK (runtime_min IS NULL OR runtime_min > 0),
  mpa_rating TEXT,
  director TEXT,
  synopsis TEXT,                             -- original editorial text, spoiler-free
  comedy_style TEXT,                         -- "Is it worth watching?" block
  good_for TEXT,
  heads_up TEXT,                             -- content notes
  poster_url TEXT,                           -- NULL => typographic placeholder is rendered
  poster_source TEXT,                        -- licence/attribution of poster_url
  tmdb_id INTEGER UNIQUE,
  imdb_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','published','archived')),
  is_featured INTEGER NOT NULL DEFAULT 0,
  data_source TEXT NOT NULL,                 -- where metadata came from
  is_demo INTEGER NOT NULL DEFAULT 0,        -- 1 => seed data not yet verified against a licensed source
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (title, year)                       -- deduplication guard
);
CREATE INDEX idx_movies_status ON movies(status, year);

CREATE TABLE movie_genres (
  movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  genre_id INTEGER NOT NULL REFERENCES genres(id) ON DELETE CASCADE,
  PRIMARY KEY (movie_id, genre_id)
);
CREATE INDEX idx_movie_genres_genre ON movie_genres(genre_id);

CREATE TABLE tv_shows (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  first_air_year INTEGER,
  last_air_year INTEGER,
  synopsis TEXT,
  poster_url TEXT, poster_source TEXT,
  tmdb_id INTEGER UNIQUE, imdb_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','published','archived')),
  data_source TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (title, first_air_year)
);

CREATE TABLE episodes (
  id INTEGER PRIMARY KEY,
  tv_show_id INTEGER NOT NULL REFERENCES tv_shows(id) ON DELETE CASCADE,
  season INTEGER NOT NULL CHECK (season >= 0),
  episode INTEGER NOT NULL CHECK (episode >= 0),
  title TEXT,
  air_date TEXT,
  synopsis TEXT,
  data_source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tv_show_id, season, episode)
);

CREATE TABLE actors (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tmdb_id INTEGER UNIQUE,
  imdb_id TEXT UNIQUE,
  data_source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE movie_cast (
  movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  actor_id INTEGER NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  character_name TEXT,
  billing_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (movie_id, actor_id)
);
CREATE INDEX idx_movie_cast_actor ON movie_cast(actor_id);

CREATE TABLE scenes (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL,
  movie_id INTEGER REFERENCES movies(id) ON DELETE CASCADE,
  episode_id INTEGER REFERENCES episodes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  context TEXT,                               -- what leads up to the scene
  what_happens TEXT,
  why_it_works TEXT,
  characters TEXT,                            -- comma separated character names
  keywords TEXT,                              -- search terms for the scene finder
  has_spoilers INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','published','archived')),
  data_source TEXT NOT NULL DEFAULT 'editorial',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((movie_id IS NOT NULL) <> (episode_id IS NOT NULL)),   -- exactly one parent
  UNIQUE (movie_id, slug)
);

CREATE TABLE movie_collections (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  intro TEXT NOT NULL,                        -- editorial intro; collections without one are not published
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','published','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE collection_items (
  collection_id INTEGER NOT NULL REFERENCES movie_collections(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  note TEXT,                                  -- why this film is on the list
  PRIMARY KEY (collection_id, movie_id),
  UNIQUE (collection_id, position)
);

CREATE TABLE streaming_providers (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  homepage_url TEXT NOT NULL,
  search_url_template TEXT,                   -- {q} is replaced by the URL-encoded title; NULL => no search link
  is_amazon INTEGER NOT NULL DEFAULT 0,       -- 1 => affiliate tag may be appended
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

-- One row = one verified fact: "movie X is available on provider Y in country Z as offer_type".
-- Rows are only shown publicly while status='verified' and last_verified is fresh.
CREATE TABLE streaming_availability (
  id INTEGER PRIMARY KEY,
  movie_id INTEGER REFERENCES movies(id) ON DELETE CASCADE,
  tv_show_id INTEGER REFERENCES tv_shows(id) ON DELETE CASCADE,
  provider_id INTEGER NOT NULL REFERENCES streaming_providers(id) ON DELETE CASCADE,
  country TEXT NOT NULL CHECK (length(country) = 2),
  offer_type TEXT NOT NULL CHECK (offer_type IN ('stream','free','rent','buy')),
  deep_link TEXT,
  status TEXT NOT NULL DEFAULT 'unverified' CHECK (status IN ('unverified','verified','expired')),
  data_source TEXT NOT NULL,                  -- e.g. 'manual:<checker>', 'tmdb-justwatch', 'watchmode'
  last_verified TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((movie_id IS NOT NULL) <> (tv_show_id IS NOT NULL)),
  CHECK (status <> 'verified' OR last_verified IS NOT NULL)
);
CREATE UNIQUE INDEX uq_avail_movie ON streaming_availability(movie_id, provider_id, country, offer_type) WHERE movie_id IS NOT NULL;
CREATE UNIQUE INDEX uq_avail_show ON streaming_availability(tv_show_id, provider_id, country, offer_type) WHERE tv_show_id IS NOT NULL;

CREATE TABLE facebook_pages (
  id INTEGER PRIMARY KEY,
  fb_page_id TEXT UNIQUE,                     -- Meta page id (optional until API access exists)
  code TEXT NOT NULL UNIQUE,                  -- short internal code used as utm_campaign, e.g. page001
  name TEXT NOT NULL,
  monetization_status TEXT NOT NULL DEFAULT 'not_eligible' CHECK (monetization_status IN ('monetized','in_review','not_eligible','restricted')),
  primary_country TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE affiliate_tracking_ids (
  id INTEGER PRIMARY KEY,
  tracking_id TEXT NOT NULL UNIQUE,           -- e.g. scenefinder-p001-20
  network TEXT NOT NULL DEFAULT 'amazon',
  marketplace TEXT NOT NULL DEFAULT 'US',
  facebook_page_id INTEGER UNIQUE REFERENCES facebook_pages(id) ON DELETE SET NULL,  -- one tag per page
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX uq_default_tag ON affiliate_tracking_ids(network, marketplace) WHERE is_default = 1;

CREATE TABLE affiliate_links (
  id INTEGER PRIMARY KEY,
  movie_id INTEGER REFERENCES movies(id) ON DELETE CASCADE,   -- NULL => site-wide link (e.g. Prime membership)
  network TEXT NOT NULL DEFAULT 'amazon',
  marketplace TEXT NOT NULL DEFAULT 'US',
  asin TEXT,
  product_type TEXT NOT NULL CHECK (product_type IN ('prime_video','prime_membership','digital_purchase','digital_rental','dvd','bluray','merchandise','related_product','search')),
  label TEXT NOT NULL,                        -- CTA text shown to the user
  destination_url TEXT NOT NULL,              -- canonical amazon.com URL WITHOUT tag; tag is appended at render time
  commission_category TEXT,                   -- as named in the Associates fee schedule
  bounty_type TEXT,                           -- NULL when no bounty applies
  availability_status TEXT NOT NULL DEFAULT 'unverified' CHECK (availability_status IN ('unverified','available','unavailable')),
  link_status TEXT NOT NULL DEFAULT 'draft' CHECK (link_status IN ('draft','active','paused','broken')),
  last_verified TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (destination_url LIKE 'https://www.amazon.%'),
  CHECK (link_status <> 'active' OR last_verified IS NOT NULL)   -- cannot go live unverified
);
CREATE UNIQUE INDEX uq_aff_link ON affiliate_links(movie_id, marketplace, product_type, destination_url);

CREATE TABLE facebook_videos (
  id INTEGER PRIMARY KEY,
  facebook_page_id INTEGER NOT NULL REFERENCES facebook_pages(id) ON DELETE CASCADE,
  fb_video_id TEXT,                            -- Meta video id once published
  code TEXT NOT NULL,                          -- internal code used as utm_content, e.g. video001
  movie_id INTEGER REFERENCES movies(id) ON DELETE SET NULL,
  scene_id INTEGER REFERENCES scenes(id) ON DELETE SET NULL,
  content_category TEXT,
  target_country TEXT,
  campaign_id TEXT,
  utm_source TEXT NOT NULL DEFAULT 'facebook',
  utm_medium TEXT NOT NULL DEFAULT 'organic_social',
  publish_date TEXT,
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (facebook_page_id, code)
);
CREATE UNIQUE INDEX uq_fb_video ON facebook_videos(fb_video_id) WHERE fb_video_id IS NOT NULL;

-- Rights ledger: what are we allowed to do with a piece of content, and on what basis.
CREATE TABLE content_rights (
  id INTEGER PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('movie','tv_show','scene','facebook_video','image')),
  subject_id INTEGER NOT NULL,
  rights_basis TEXT NOT NULL CHECK (rights_basis IN ('licensed','owned','api_terms','fair_use_claim','public_domain','unknown')),
  licensor TEXT,
  scope TEXT,                                  -- what the grant covers
  evidence_url TEXT,
  monetization_cleared INTEGER NOT NULL DEFAULT 0,   -- usage rights do not imply monetisation eligibility
  expires_at TEXT,
  reviewed_by TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (subject_type, subject_id, rights_basis)
);

-- First-party analytics. No cookies: visitor_hash = sha256(daily salt + ip + ua), rotated daily.
CREATE TABLE traffic_events (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL DEFAULT (datetime('now')),
  day TEXT NOT NULL DEFAULT (date('now')),
  event TEXT NOT NULL CHECK (event IN ('pageview','engaged','scroll','provider_click','affiliate_click','internal_cta','watchlist_add','search')),
  path TEXT NOT NULL,
  movie_id INTEGER REFERENCES movies(id) ON DELETE SET NULL,
  visitor_hash TEXT NOT NULL,
  session_id TEXT,
  country TEXT,
  device TEXT,
  in_app_browser TEXT,                         -- 'facebook','instagram', NULL
  referrer_host TEXT,
  utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_content TEXT,
  label TEXT,                                  -- provider slug / cta id / scroll depth
  value INTEGER,
  affiliate_link_id INTEGER REFERENCES affiliate_links(id) ON DELETE SET NULL,
  tracking_id TEXT,
  variants TEXT                                -- JSON {experimentKey: variant}
);
CREATE INDEX idx_events_day ON traffic_events(day, event);
CREATE INDEX idx_events_movie ON traffic_events(movie_id, event);
CREATE INDEX idx_events_campaign ON traffic_events(utm_campaign, utm_content);

-- Conversions reported by a network (imported), never inferred from clicks.
CREATE TABLE conversion_events (
  id INTEGER PRIMARY KEY,
  network TEXT NOT NULL DEFAULT 'amazon',
  tracking_id TEXT NOT NULL,
  report_date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ordered_item','shipped_item','returned_item','bounty')),
  asin TEXT,
  product_title TEXT,
  category TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  revenue_usd REAL,                            -- item price
  earnings_usd REAL,                           -- commission/bounty
  data_source TEXT NOT NULL,                   -- report file / API
  external_ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (network, tracking_id, report_date, kind, asin, external_ref)
);

-- Money ledger. `stage` keeps estimated / confirmed / paid strictly apart.
CREATE TABLE revenue_reports (
  id INTEGER PRIMARY KEY,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('facebook','amazon','display_ads','other_affiliate','sponsorship')),
  stage TEXT NOT NULL CHECK (stage IN ('estimated','confirmed','paid')),
  amount_usd REAL NOT NULL,
  facebook_page_id INTEGER REFERENCES facebook_pages(id) ON DELETE SET NULL,
  tracking_id TEXT,
  facebook_views INTEGER,                      -- optional context metrics for FB rows
  qualified_views INTEGER,
  outbound_clicks INTEGER,
  data_source TEXT NOT NULL,                   -- where the number was read from
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (period_end >= period_start)
);
CREATE INDEX idx_revenue_period ON revenue_reports(period_start, source, stage);

CREATE TABLE operating_costs (
  id INTEGER PRIMARY KEY,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  amount_usd REAL NOT NULL CHECK (amount_usd >= 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (period_end >= period_start)
);

CREATE TABLE users (                           -- reserved for Phase 4 accounts; MVP watchlist is device-local
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','editor','admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE watchlists (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, movie_id)
);

CREATE TABLE experiments (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  hypothesis TEXT,
  variants TEXT NOT NULL,                      -- JSON array of variant keys; first is control
  primary_metric TEXT NOT NULL DEFAULT 'provider_ctr',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','running','paused','completed')),
  started_at TEXT, ended_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE experiment_results (              -- frozen snapshot when an experiment is closed
  id INTEGER PRIMARY KEY,
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  variant TEXT NOT NULL,
  visitors INTEGER NOT NULL DEFAULT 0,
  provider_clicks INTEGER NOT NULL DEFAULT 0,
  affiliate_clicks INTEGER NOT NULL DEFAULT 0,
  confirmed_earnings_usd REAL,
  snapshot_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (experiment_id, variant, snapshot_at)
);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL DEFAULT (datetime('now')),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  detail TEXT
);
CREATE INDEX idx_audit_ts ON audit_logs(ts);
