-- Additive, non-destructive schema migration for the security audit.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique ON users (lower(email));
CREATE TABLE IF NOT EXISTS store_settings (id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1), settings JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by VARCHAR(254));
CREATE TABLE IF NOT EXISTS store_announcements (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), title VARCHAR(140) NOT NULL, body TEXT NOT NULL, created_by VARCHAR(254) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), published BOOLEAN NOT NULL DEFAULT true);
CREATE INDEX IF NOT EXISTS store_announcements_published_idx ON store_announcements(published, created_at DESC);
CREATE TABLE IF NOT EXISTS api_rate_limits (key_hash CHAR(64) PRIMARY KEY, window_started_at TIMESTAMPTZ NOT NULL, attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0), expires_at TIMESTAMPTZ NOT NULL);
CREATE INDEX IF NOT EXISTS api_rate_limits_expires_idx ON api_rate_limits(expires_at);
