-- Celie Social Hub - foundation: branches, RBAC, sessions, audit, settings.
-- Conventions: ids are prefixed random strings (e.g. usr_...), timestamps are ISO-8601 UTC TEXT,
-- money is INTEGER VND, JSON is stored as TEXT. D1 enforces foreign keys.

CREATE TABLE branches (
  id            TEXT PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  address       TEXT,
  district      TEXT,
  city          TEXT NOT NULL DEFAULT 'Ho Chi Minh City',
  timezone      TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  status        TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'closed')),
  opening_date  TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

INSERT INTO branches (id, code, name, address, district, city, status, created_at, updated_at)
VALUES ('br_tanphu', 'TANPHU', 'Celie Nail Studio - Tan Phu', NULL, 'Tan Phu', 'Ho Chi Minh City', 'planned',
        '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

-- System roles resolve their permissions from code (shared/permissions.ts) so they never drift.
-- Custom roles store their permission list in `permissions` (JSON array).
CREATE TABLE roles (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL UNIQUE,
  description  TEXT,
  permissions  TEXT NOT NULL DEFAULT '[]',
  is_system    INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

INSERT INTO roles (id, name, description, is_system, created_at, updated_at) VALUES
  ('owner',              'Owner',              'Studio owner. Full access including users, settings and cashback payment.', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('admin',              'Administrator',      'Operations administrator. Full access except ownership transfer.',          1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('marketing_manager',  'Marketing Manager',  'Approves content, runs campaigns, verifies creator deliverables, approves cashback.', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('content_creator',    'Content Creator',    'Drafts content, manages media and the content calendar.',                 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('community_operator', 'Community Operator', 'Handles inquiries, customer records, bookings and daily follow-ups.',      1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('finance',            'Finance',            'Pays approved cashback and exports payment records.',                     1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('analyst',            'Analyst (read-only)', 'Read-only access to analytics and non-sensitive records.',               1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

CREATE TABLE users (
  id                    TEXT PRIMARY KEY,
  email                 TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name          TEXT NOT NULL,
  password_hash         TEXT NOT NULL,
  role_id               TEXT NOT NULL REFERENCES roles(id),
  branch_id             TEXT REFERENCES branches(id),          -- NULL = access to all branches
  status                TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  must_change_password  INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  failed_login_count    INTEGER NOT NULL DEFAULT 0,
  locked_until          TEXT,
  last_login_at         TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX idx_users_role ON users(role_id);

-- Session ids are SHA-256 hashes of the cookie token; the raw token is never stored.
CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  ip            TEXT,
  user_agent    TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- Append-only. metadata must never contain personal data (contact details, message bodies).
CREATE TABLE audit_logs (
  id             TEXT PRIMARY KEY,
  actor_user_id  TEXT,
  actor_email    TEXT,
  action         TEXT NOT NULL,
  entity_type    TEXT NOT NULL,
  entity_id      TEXT,
  summary        TEXT,
  metadata       TEXT,
  ip             TEXT,
  user_agent     TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs(created_at);
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_actor ON audit_logs(actor_user_id);

CREATE TABLE system_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_by  TEXT,
  updated_at  TEXT NOT NULL
);

-- Proof of erasure without personal data: only a keyed hash of the erased customer id.
CREATE TABLE erasure_log (
  id              TEXT PRIMARY KEY,
  subject_type    TEXT NOT NULL CHECK (subject_type IN ('customer', 'creator')),
  subject_hash    TEXT NOT NULL,
  requested_via   TEXT NOT NULL,
  erased_by       TEXT NOT NULL,
  erased_at       TEXT NOT NULL
);
