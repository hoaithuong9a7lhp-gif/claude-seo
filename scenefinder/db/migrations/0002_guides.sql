-- Pillar pages ("guides") for topic clusters. A guide is the hub; its spokes are movie pages
-- and collections. guide_movies gives every spoke an automatic link back to its hub.
CREATE TABLE guides (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  cluster_key TEXT NOT NULL UNIQUE,            -- one pillar per cluster (prevents keyword cannibalisation)
  title TEXT NOT NULL,
  description TEXT NOT NULL,                   -- meta description, <= 160 chars
  target_keyword TEXT NOT NULL,
  intro TEXT NOT NULL,
  body_json TEXT NOT NULL,                     -- {sections:[{id,h2,paras[],movies[]}], faq:[{q,a}], collections:[slug]}
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','published','archived')),
  reviewed_by TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (length(description) <= 160),
  CHECK (json_valid(body_json))
);
CREATE TABLE guide_movies (
  guide_id INTEGER NOT NULL REFERENCES guides(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  PRIMARY KEY (guide_id, movie_id)
);
CREATE INDEX idx_guide_movies_movie ON guide_movies(movie_id);
