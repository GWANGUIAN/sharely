-- Rows are never counted down. A space uses up its registration key for good, so a deleted space
-- keeps its row, without anything about its devices.
CREATE TABLE registration_keys (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  memo TEXT NOT NULL,
  max_uses INTEGER NOT NULL CHECK (max_uses > 0),
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked_at INTEGER
) STRICT;

CREATE TABLE spaces (
  id TEXT PRIMARY KEY,
  registration_key_id TEXT NOT NULL REFERENCES registration_keys (id),
  created_at INTEGER NOT NULL,
  -- What the space itself last reported. The sum is the size of the bucket.
  stored_bytes INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER
) STRICT;
CREATE INDEX spaces_by_key ON spaces (registration_key_id);

CREATE TABLE pairing_codes (
  code_hash TEXT PRIMARY KEY,
  pairing_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE TABLE recoveries (
  space_id TEXT PRIMARY KEY REFERENCES spaces (id),
  lookup_hash TEXT NOT NULL UNIQUE,
  bundle TEXT NOT NULL,
  anchor_revision INTEGER NOT NULL
) STRICT;
