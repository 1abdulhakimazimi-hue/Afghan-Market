-- Afghan Market monetization ledger v1
-- Additive only. Run only on the isolated QA branch before enabling APIs.

CREATE TABLE IF NOT EXISTS monetization_source_settings (
  source_key TEXT PRIMARY KEY CHECK (source_key IN (
    'ads_banner','ads_video','app_sale_commission','featured_listing',
    'subscription','business_promotion','paid_service','affiliate'
  )),
  enabled BOOLEAN NOT NULL DEFAULT false,
  platform_bps INTEGER NOT NULL DEFAULT 10000 CHECK (platform_bps BETWEEN 0 AND 10000),
  user_bps INTEGER NOT NULL DEFAULT 0 CHECK (user_bps BETWEEN 0 AND 10000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by VARCHAR(254),
  CHECK (platform_bps + user_bps = 10000)
);

INSERT INTO monetization_source_settings(source_key,enabled,platform_bps,user_bps) VALUES
 ('ads_banner',false,10000,0),
 ('ads_video',false,10000,0),
 ('app_sale_commission',false,8000,2000),
 ('featured_listing',false,10000,0),
 ('subscription',false,10000,0),
 ('business_promotion',false,10000,0),
 ('paid_service',false,10000,0),
 ('affiliate',false,7000,3000)
ON CONFLICT (source_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS monetization_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(80) NOT NULL UNIQUE,
  kind VARCHAR(24) NOT NULL CHECK (kind IN ('subscription','featured_listing','paid_service','advertising')),
  name VARCHAR(140) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_minor BIGINT NOT NULL CHECK (price_minor >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'AFN' CHECK (currency ~ '^[A-Z]{3}$'),
  duration_days INTEGER CHECK (duration_days IS NULL OR duration_days BETWEEN 1 AND 3650),
  active BOOLEAN NOT NULL DEFAULT false,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS monetization_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key VARCHAR(180) NOT NULL UNIQUE,
  source_key TEXT NOT NULL REFERENCES monetization_source_settings(source_key),
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
  gross_minor BIGINT NOT NULL CHECK (gross_minor > 0),
  platform_minor BIGINT NOT NULL CHECK (platform_minor >= 0),
  user_minor BIGINT NOT NULL DEFAULT 0 CHECK (user_minor >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'AFN' CHECK (currency ~ '^[A-Z]{3}$'),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  external_reference VARCHAR(180),
  evidence_ref TEXT NOT NULL,
  description VARCHAR(500) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by VARCHAR(254) NOT NULL,
  verified_by VARCHAR(254),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ,
  CHECK (platform_minor + user_minor = gross_minor),
  CHECK (status <> 'confirmed' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL AND length(evidence_ref) >= 8))
);

CREATE UNIQUE INDEX IF NOT EXISTS monetization_external_reference_uq
 ON monetization_transactions(external_reference) WHERE external_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS monetization_transactions_status_created_idx
 ON monetization_transactions(status,created_at DESC);
CREATE INDEX IF NOT EXISTS monetization_transactions_source_created_idx
 ON monetization_transactions(source_key,created_at DESC);
CREATE INDEX IF NOT EXISTS monetization_transactions_user_created_idx
 ON monetization_transactions(user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS wallet_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES monetization_transactions(id),
  wallet_type VARCHAR(12) NOT NULL CHECK (wallet_type IN ('platform','user')),
  user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  entry_type VARCHAR(8) NOT NULL CHECK (entry_type IN ('credit','debit')),
  currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((wallet_type='platform' AND user_id IS NULL) OR (wallet_type='user' AND user_id IS NOT NULL)),
  UNIQUE(transaction_id,wallet_type,user_id,entry_type)
);
CREATE INDEX IF NOT EXISTS wallet_ledger_platform_idx
 ON wallet_ledger(currency,created_at DESC) WHERE wallet_type='platform';
CREATE UNIQUE INDEX IF NOT EXISTS wallet_ledger_platform_entry_uq
 ON wallet_ledger(transaction_id,entry_type) WHERE wallet_type='platform';
CREATE UNIQUE INDEX IF NOT EXISTS wallet_ledger_user_entry_uq
 ON wallet_ledger(transaction_id,user_id,entry_type) WHERE wallet_type='user';
CREATE INDEX IF NOT EXISTS wallet_ledger_user_idx
 ON wallet_ledger(user_id,currency,created_at DESC) WHERE wallet_type='user';

CREATE OR REPLACE FUNCTION prevent_wallet_ledger_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'wallet ledger is append-only';
END;
$$;
DROP TRIGGER IF EXISTS wallet_ledger_no_update ON wallet_ledger;
CREATE TRIGGER wallet_ledger_no_update BEFORE UPDATE OR DELETE ON wallet_ledger
 FOR EACH ROW EXECUTE FUNCTION prevent_wallet_ledger_mutation();

CREATE OR REPLACE FUNCTION confirm_monetization_transaction(p_transaction_id UUID,p_verified_by TEXT)
RETURNS TABLE(transaction_id UUID, transaction_status TEXT, platform_minor BIGINT, user_minor BIGINT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE t monetization_transactions%ROWTYPE;
BEGIN
  SELECT * INTO t FROM monetization_transactions WHERE id=p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'transaction_not_found'; END IF;
  IF t.status='confirmed' THEN
    RETURN QUERY SELECT t.id,t.status::text,t.platform_minor,t.user_minor;
    RETURN;
  END IF;
  IF t.status <> 'pending' THEN RAISE EXCEPTION 'transaction_not_pending'; END IF;
  IF p_verified_by IS NULL OR length(trim(p_verified_by)) < 3 THEN RAISE EXCEPTION 'verifier_required'; END IF;
  IF t.external_reference IS NULL OR length(trim(t.external_reference)) < 6 THEN RAISE EXCEPTION 'external_reference_required'; END IF;
  IF length(trim(t.evidence_ref)) < 8 THEN RAISE EXCEPTION 'evidence_required'; END IF;

  IF t.platform_minor > 0 THEN
    INSERT INTO wallet_ledger(transaction_id,wallet_type,user_id,amount_minor,entry_type,currency)
     VALUES(t.id,'platform',NULL,t.platform_minor,'credit',t.currency)
     ON CONFLICT DO NOTHING;
  END IF;
  IF t.user_minor > 0 AND t.user_id IS NOT NULL THEN
    INSERT INTO wallet_ledger(transaction_id,wallet_type,user_id,amount_minor,entry_type,currency)
     VALUES(t.id,'user',t.user_id,t.user_minor,'credit',t.currency)
     ON CONFLICT(transaction_id,wallet_type,user_id,entry_type) DO NOTHING;
  ELSIF t.user_minor > 0 THEN
    RAISE EXCEPTION 'beneficiary_required_for_user_share';
  END IF;
  UPDATE monetization_transactions SET status='confirmed',verified_by=lower(trim(p_verified_by)),verified_at=now()
   WHERE id=t.id RETURNING * INTO t;
  RETURN QUERY SELECT t.id,t.status::text,t.platform_minor,t.user_minor;
END;
$$;

REVOKE ALL ON FUNCTION confirm_monetization_transaction(UUID,TEXT) FROM PUBLIC;

CREATE TABLE IF NOT EXISTS payout_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'AFN' CHECK (currency ~ '^[A-Z]{3}$'),
  destination_type VARCHAR(24) NOT NULL CHECK (destination_type IN ('bank_future','manual_contact')),
  destination_hint VARCHAR(120) NOT NULL,
  idempotency_key VARCHAR(180) NOT NULL UNIQUE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  admin_note VARCHAR(500),
  reviewed_by VARCHAR(254),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS payout_requests_user_created_idx ON payout_requests(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS payout_requests_status_created_idx ON payout_requests(status,created_at DESC);

CREATE TABLE IF NOT EXISTS ad_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  advertiser_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  title VARCHAR(140) NOT NULL,
  format VARCHAR(12) NOT NULL CHECK (format IN ('banner','video','business')),
  body VARCHAR(500) NOT NULL DEFAULT '',
  creative_url TEXT,
  target_url TEXT,
  budget_minor BIGINT NOT NULL CHECK (budget_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'AFN' CHECK (currency ~ '^[A-Z]{3}$'),
  payment_transaction_id UUID UNIQUE REFERENCES monetization_transactions(id),
  status VARCHAR(16) NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment','pending_review','active','paused','rejected','completed')),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS ad_campaigns_status_idx ON ad_campaigns(status,starts_at,ends_at);

CREATE TABLE IF NOT EXISTS affiliate_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_code VARCHAR(80) NOT NULL UNIQUE,
  referrer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referred_user_id UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  conversion_transaction_id UUID UNIQUE REFERENCES monetization_transactions(id) ON DELETE SET NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','converted','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  converted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS affiliate_referrals_referrer_idx ON affiliate_referrals(referrer_user_id,created_at DESC);

INSERT INTO monetization_plans(slug,kind,name,description,price_minor,currency,duration_days,active)
VALUES
 ('gold-monthly','subscription','اشتراک ویژه یک‌ماهه','امکانات ویژهٔ حساب کاربری',0,'AFN',30,false),
 ('featured-week','featured_listing','معرفی ویژه هفت‌روزه','نمایش برجستهٔ برنامه',0,'AFN',7,false),
 ('business-banner-week','advertising','تبلیغ بنری هفت‌روزه','جایگاه تبلیغاتی بنری',0,'AFN',7,false),
 ('business-video-week','advertising','تبلیغ ویدیویی هفت‌روزه','جایگاه تبلیغاتی ویدیویی',0,'AFN',7,false),
 ('paid-support','paid_service','خدمات پشتیبانی ویژه','خدمات پولی پس از تعیین قیمت',0,'AFN',NULL,false)
ON CONFLICT(slug) DO NOTHING;


-- Activation records for benefits that are never granted before a confirmed payment.
CREATE TABLE IF NOT EXISTS user_subscriptions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 plan_id UUID NOT NULL REFERENCES monetization_plans(id),
 payment_transaction_id UUID NOT NULL UNIQUE REFERENCES monetization_transactions(id),
 starts_at TIMESTAMPTZ NOT NULL,
 ends_at TIMESTAMPTZ NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK(status IN ('active','expired','cancelled')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(ends_at>starts_at)
);
CREATE INDEX IF NOT EXISTS user_subscriptions_user_idx ON user_subscriptions(user_id,status,ends_at DESC);

CREATE TABLE IF NOT EXISTS featured_listings (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 app_id UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
 plan_id UUID NOT NULL REFERENCES monetization_plans(id),
 payment_transaction_id UUID NOT NULL UNIQUE REFERENCES monetization_transactions(id),
 starts_at TIMESTAMPTZ NOT NULL,
 ends_at TIMESTAMPTZ NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK(status IN ('active','expired','cancelled')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(ends_at>starts_at)
);
CREATE INDEX IF NOT EXISTS featured_listings_active_idx ON featured_listings(status,ends_at DESC);

CREATE TABLE IF NOT EXISTS paid_service_orders (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 plan_id UUID NOT NULL REFERENCES monetization_plans(id),
 payment_transaction_id UUID NOT NULL UNIQUE REFERENCES monetization_transactions(id),
 status VARCHAR(16) NOT NULL DEFAULT 'paid' CHECK(status IN ('pending','paid','fulfilled','refunded')),
 service_note TEXT NOT NULL DEFAULT '',
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 fulfilled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS paid_service_orders_user_idx ON paid_service_orders(user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS ad_events (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id UUID NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
 event_type VARCHAR(12) NOT NULL CHECK(event_type IN ('impression','click')),
 event_key VARCHAR(100) NOT NULL,
 visitor_hash CHAR(64) NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(campaign_id,event_type,event_key)
);
CREATE INDEX IF NOT EXISTS ad_events_campaign_date_idx ON ad_events(campaign_id,event_type,created_at DESC);

-- One reusable invitation code per user; a code can create many referral records.
CREATE TABLE IF NOT EXISTS affiliate_codes (
 user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 referral_code VARCHAR(80) NOT NULL UNIQUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE affiliate_referrals DROP CONSTRAINT IF EXISTS affiliate_referrals_referral_code_key;
CREATE INDEX IF NOT EXISTS affiliate_referrals_code_idx ON affiliate_referrals(referral_code,created_at DESC);
ALTER TABLE monetization_transactions ADD COLUMN IF NOT EXISTS referred_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS monetization_transactions_referred_idx ON monetization_transactions(referred_user_id,created_at DESC);
