-- Afghan Store initial PostgreSQL schema
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name VARCHAR(80) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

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
CREATE INDEX IF NOT EXISTS auth_sessions_user_active_idx ON auth_sessions(user_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS auth_sessions_admin_active_idx ON auth_sessions(lower(email), expires_at) WHERE role = 'admin' AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS apps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category VARCHAR(40) NOT NULL,
  version VARCHAR(40) NOT NULL,
  package_name VARCHAR(180),
  icon_url TEXT,
  apk_object_key TEXT,
  apk_sha256 CHAR(64),
  file_size BIGINT,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','rejected','suspended')),
  rejection_reason TEXT,
  downloads BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS apps_status_created_idx ON apps(status, created_at DESC);
CREATE INDEX IF NOT EXISTS apps_category_idx ON apps(category);
CREATE INDEX IF NOT EXISTS apps_name_search_idx ON apps USING GIN (to_tsvector('simple', name || ' ' || description));

CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  reporter_email VARCHAR(254),
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewed','closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_email VARCHAR(254) NOT NULL,
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(40),
  target_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- کیف پول اعتبار و عضویت طلایی کاربران (نسخه ۱.۰.۰)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS credit_balance BIGINT NOT NULL DEFAULT 0 CHECK (credit_balance >= 0),
  ADD COLUMN IF NOT EXISTS account_tier VARCHAR(20) NOT NULL DEFAULT 'standard'
    CHECK (account_tier IN ('standard','gold')),
  ADD COLUMN IF NOT EXISTS gold_since TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS credit_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL CHECK (amount > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'AFN',
  transaction_type VARCHAR(20) NOT NULL
    CHECK (transaction_type IN ('purchase','bonus','refund','admin_adjustment')),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending','paid','failed','refunded')),
  payment_provider VARCHAR(40),
  provider_reference VARCHAR(180) UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS credit_transactions_user_created_idx
  ON credit_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS credit_transactions_status_idx
  ON credit_transactions(payment_status, created_at DESC);

-- این ساختار فقط پرداخت‌های تأییدشده را برای شارژ حساب نگه می‌دارد.
-- فعال‌سازی خودکار اعتبار و عضویت طلایی باید پس از اتصال درگاه پرداخت و تأیید امن وب‌هوک انجام شود.


-- حداکثر شش تصویر معرفی برای هر برنامه
ALTER TABLE apps ADD COLUMN IF NOT EXISTS screenshots JSONB NOT NULL DEFAULT '[]'::jsonb;


-- پروفایل حساب‌های تجاری توسعه‌دهندگان
CREATE TABLE IF NOT EXISTS business_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  business_name VARCHAR(120) NOT NULL,
  developer_name VARCHAR(120) NOT NULL,
  contact_email VARCHAR(254) NOT NULL,
  website_url TEXT,
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS business_profiles_status_idx
  ON business_profiles(status);

-- امتیازها و نظرهای کاربران برای برنامه‌ها
CREATE TABLE IF NOT EXISTS app_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review_text VARCHAR(1200) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (app_id, user_id)
);

CREATE INDEX IF NOT EXISTS app_reviews_app_created_idx
  ON app_reviews(app_id, created_at DESC);


-- Store-wide settings (admin-controlled).
CREATE TABLE IF NOT EXISTS store_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by VARCHAR(254)
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique ON users (lower(email));

-- اطلاعیه‌های عمومی افغان مارکت
CREATE TABLE IF NOT EXISTS store_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(140) NOT NULL,
  body TEXT NOT NULL,
  created_by VARCHAR(254) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS store_announcements_published_idx ON store_announcements(published, created_at DESC);


-- Rate limits for login, registration, reports, reviews, downloads and submissions.
CREATE TABLE IF NOT EXISTS request_rate_limits (
  bucket_key VARCHAR(64) PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  request_count INTEGER NOT NULL DEFAULT 1 CHECK (request_count > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (bucket_key ~ '^[0-9a-f]{64}$')
);
CREATE INDEX IF NOT EXISTS request_rate_limits_updated_idx ON request_rate_limits(updated_at);
