-- Turkish bank-card payout preparation. Additive and fail-closed.
-- Run only on qa-monetization-ledger-2026-12-24. No provider is enabled.
-- PAN, CVV, PIN and raw cardholder credentials must never be stored here.

CREATE TABLE IF NOT EXISTS payout_provider_connections (
  provider_key text PRIMARY KEY,
  provider_state text NOT NULL DEFAULT 'unverified' CHECK (provider_state IN ('unverified','sandbox_only','configured','disabled','rejected')),
  source_country char(2) NOT NULL DEFAULT 'AF' CHECK (source_country='AF'),
  destination_country char(2) NOT NULL DEFAULT 'TR' CHECK (destination_country='TR'),
  payout_method text NOT NULL DEFAULT 'card' CHECK (payout_method='card'),
  destination_market_verified boolean NOT NULL DEFAULT false,
  origin_market_verified boolean NOT NULL DEFAULT false,
  merchant_kyb_approved boolean NOT NULL DEFAULT false,
  card_tokenization_verified boolean NOT NULL DEFAULT false,
  ownership_verification_verified boolean NOT NULL DEFAULT false,
  webhook_signature_verified boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT false,
  support_evidence_url text,
  last_verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (enabled = false OR (
    provider_state='configured' AND destination_market_verified AND origin_market_verified
    AND merchant_kyb_approved AND card_tokenization_verified
    AND ownership_verification_verified AND webhook_signature_verified
  ))
);

ALTER TABLE monetization_runtime_settings
  ADD COLUMN IF NOT EXISTS turkish_card_payouts_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS payout_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider_key text NOT NULL REFERENCES payout_provider_connections(provider_key),
  method_type text NOT NULL DEFAULT 'turkish_bank_card' CHECK (method_type='turkish_bank_card'),
  country_code char(2) NOT NULL DEFAULT 'TR' CHECK (country_code='TR'),
  card_brand text NOT NULL CHECK (card_brand IN ('visa','mastercard','troy','other')),
  card_last4 char(4) NOT NULL CHECK (card_last4 ~ '^[0-9]{4}$'),
  provider_method_ref_ciphertext bytea NOT NULL,
  provider_method_ref_hash char(64) NOT NULL,
  provider_customer_ref text,
  ownership_status text NOT NULL DEFAULT 'pending' CHECK (ownership_status IN ('pending','verified','failed')),
  eligibility_status text NOT NULL DEFAULT 'pending' CHECK (eligibility_status IN ('pending','eligible','ineligible')),
  method_status text NOT NULL DEFAULT 'pending_verification' CHECK (method_status IN ('pending_verification','verified','ineligible','revoked')),
  provider_verification_ref text,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,provider_key,provider_method_ref_hash),
  CHECK (method_status<>'verified' OR (ownership_status='verified' AND eligibility_status='eligible' AND verified_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS payout_methods_user_idx ON payout_methods(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS payout_methods_provider_status_idx ON payout_methods(provider_key,method_status);

ALTER TABLE payout_requests
  ADD COLUMN IF NOT EXISTS payout_method_id uuid REFERENCES payout_methods(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS provider_key text REFERENCES payout_provider_connections(provider_key),
  ADD COLUMN IF NOT EXISTS fee_minor bigint,
  ADD COLUMN IF NOT EXISTS net_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS payout_currency char(3) NOT NULL DEFAULT 'TRY',
  ADD COLUMN IF NOT EXISTS payout_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS exchange_rate numeric(24,10),
  ADD COLUMN IF NOT EXISTS provider_reference text,
  ADD COLUMN IF NOT EXISTS receipt_reference text,
  ADD COLUMN IF NOT EXISTS receipt_url text,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE payout_requests DROP CONSTRAINT IF EXISTS payout_requests_destination_type_check;
ALTER TABLE payout_requests ADD CONSTRAINT payout_requests_destination_type_check
  CHECK (destination_type='turkish_bank_card');
ALTER TABLE payout_requests ADD CONSTRAINT payout_requests_destination_hint_last4_check
  CHECK (destination_hint ~ '^[0-9]{4}$');
ALTER TABLE payout_requests DROP CONSTRAINT IF EXISTS payout_requests_status_check;
ALTER TABLE payout_requests ADD CONSTRAINT payout_requests_status_check
  CHECK (status IN ('pending','under_review','approved','processing','paid','rejected','failed','cancelled'));
ALTER TABLE payout_requests ADD CONSTRAINT payout_requests_fee_nonnegative_check
  CHECK (fee_minor IS NULL OR fee_minor>=0);
ALTER TABLE payout_requests ADD CONSTRAINT payout_requests_net_nonnegative_check
  CHECK (net_amount_minor IS NULL OR net_amount_minor>=0);
ALTER TABLE payout_requests ADD CONSTRAINT payout_requests_net_matches_gross_check
  CHECK (net_amount_minor IS NULL OR fee_minor IS NULL OR net_amount_minor+fee_minor=amount_minor);
ALTER TABLE payout_requests ADD CONSTRAINT payout_requests_payout_currency_try_check
  CHECK (payout_currency='TRY');
ALTER TABLE payout_requests ADD CONSTRAINT payout_requests_payout_amount_nonnegative_check
  CHECK (payout_amount_minor IS NULL OR payout_amount_minor>0);
ALTER TABLE payout_requests ADD CONSTRAINT payout_requests_paid_receipt_check
  CHECK (status<>'paid' OR (provider_reference IS NOT NULL AND receipt_reference IS NOT NULL AND paid_at IS NOT NULL AND payout_amount_minor IS NOT NULL));

CREATE INDEX IF NOT EXISTS payout_requests_method_created_idx ON payout_requests(payout_method_id,created_at DESC);
CREATE INDEX IF NOT EXISTS payout_requests_provider_reference_idx ON payout_requests(provider_key,provider_reference) WHERE provider_reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS payout_provider_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL REFERENCES payout_provider_connections(provider_key),
  provider_event_id text NOT NULL,
  payout_request_id uuid REFERENCES payout_requests(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  payload_sha256 char(64) NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  signature_verified boolean NOT NULL DEFAULT false,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider_key,provider_event_id),
  CHECK (processed_at IS NULL OR signature_verified=true)
);
CREATE INDEX IF NOT EXISTS payout_provider_events_request_idx ON payout_provider_events(payout_request_id,created_at DESC);

