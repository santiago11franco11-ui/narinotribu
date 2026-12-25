-- Cloudflare D1 schema for Nariño Tribu (replaces Firestore quotas completely)
-- The Worker also runs CREATE TABLE IF NOT EXISTS automatically on first request.

CREATE TABLE IF NOT EXISTS tribu_state (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tribu_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tribu_media_meta (
  filename TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  storage TEXT NOT NULL DEFAULT 'r2',
  created_at INTEGER NOT NULL
);

-- Fallback storage for small images when an R2 bucket is not yet bound
CREATE TABLE IF NOT EXISTS tribu_media_blobs (
  filename TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
