-- Revocable server-side sessions for user and administrator JWTs.
-- Additive only; existing user and app records are untouched.
CREATE TABLE IF NOT EXISTS auth_sessions (
  jti UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'admin')),
  email VARCHAR(254) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((role = 'user' AND user_id IS NOT NULL) OR (role = 'admin' AND user_id IS NULL))
);
CREATE INDEX IF NOT EXISTS auth_sessions_user_active_idx
  ON auth_sessions(user_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS auth_sessions_admin_active_idx
  ON auth_sessions(lower(email), expires_at) WHERE role = 'admin' AND revoked_at IS NULL;
