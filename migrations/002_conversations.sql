CREATE TABLE IF NOT EXISTS conversations(
  digest TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT '{}',
  seen BIGINT NOT NULL,
  busy_until BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS conversations_seen ON conversations(seen);
