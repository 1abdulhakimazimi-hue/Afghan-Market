-- Additive request throttling table. Existing user and store data is untouched.
CREATE TABLE IF NOT EXISTS request_rate_limits (
  bucket_key VARCHAR(64) PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  request_count INTEGER NOT NULL DEFAULT 1 CHECK (request_count > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (bucket_key ~ '^[0-9a-f]{64}$')
);
CREATE INDEX IF NOT EXISTS request_rate_limits_updated_idx ON request_rate_limits(updated_at);