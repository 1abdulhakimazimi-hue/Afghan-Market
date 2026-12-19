-- Afghan Market monetization foundation (v1.0.0)
-- Idempotent schema only. Do not mark a payment as paid without a verified provider webhook
-- or an explicit admin review of an offline payment.

CREATE TABLE IF NOT EXISTS monetization_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES users(id) ON DELETE SET NULL,
  order_type VARCHAR(30) NOT NULL
    CHECK (order_type IN ('featured_app','business_ad','gold_membership','credit_topup')),
  title VARCHAR(160) NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'AFN',
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','awaiting_payment','paid','rejected','cancelled','refunded')),
  target_app_id UUID REFERENCES apps(id) ON DELETE SET NULL,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ,
  reviewed_by VARCHAR(254),
  reviewed_at TIMESTAMPTZ,
  admin_note TEXT
);
CREATE INDEX IF NOT EXISTS monetization_orders_status_created_idx
  ON monetization_orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS monetization_orders_customer_created_idx
  ON monetization_orders(customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES monetization_orders(id) ON DELETE RESTRICT,
  provider VARCHAR(40) NOT NULL DEFAULT 'manual_pending',
  provider_reference VARCHAR(180) UNIQUE,
  payer_reference VARCHAR(180),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'AFN',
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','verified','failed','refunded')),
  proof_url TEXT,
  verified_by VARCHAR(254),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_records_order_idx ON payment_records(order_id);
CREATE INDEX IF NOT EXISTS payment_records_status_idx ON payment_records(status, created_at DESC);

CREATE TABLE IF NOT EXISTS ad_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES monetization_orders(id) ON DELETE RESTRICT,
  advertiser_name VARCHAR(160) NOT NULL,
  headline VARCHAR(160) NOT NULL,
  destination_url TEXT NOT NULL,
  image_url TEXT,
  placement VARCHAR(30) NOT NULL DEFAULT 'homepage'
    CHECK (placement IN ('homepage','category','search')),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','active','paused','completed','rejected')),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS ad_campaigns_active_idx
  ON ad_campaigns(status, starts_at, ends_at);

CREATE TABLE IF NOT EXISTS platform_revenue_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES monetization_orders(id) ON DELETE RESTRICT,
  gross_amount_minor BIGINT NOT NULL CHECK (gross_amount_minor > 0),
  platform_fee_minor BIGINT NOT NULL CHECK (platform_fee_minor >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'AFN',
  entry_type VARCHAR(20) NOT NULL DEFAULT 'sale'
    CHECK (entry_type IN ('sale','refund','adjustment')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_revenue_created_idx
  ON platform_revenue_ledger(created_at DESC);

CREATE TABLE IF NOT EXISTS owner_payout_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'AFN',
  destination_label VARCHAR(160),
  destination_reference_masked VARCHAR(80),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','paid','failed','cancelled')),
  external_reference VARCHAR(180),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  admin_note TEXT
);
CREATE INDEX IF NOT EXISTS owner_payout_status_created_idx
  ON owner_payout_records(status, created_at DESC);

-- Important:
-- 1) Revenue belongs to the platform owner; customer funds are not revenue until a paid order is verified.
-- 2) Do not store bank/card passwords, full card data, or secret payment credentials in these tables.
-- 3) Real collections and automatic payouts require a supported payment provider and verified webhook.
-- 4) The admin dashboard must calculate income only from verified payment records and ledger entries.
