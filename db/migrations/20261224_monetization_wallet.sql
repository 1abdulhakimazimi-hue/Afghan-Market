-- Afghan Market monetization ledger: additive, isolated QA migration.
-- Provider integrations, payouts and transfers remain disabled by default.

CREATE TABLE IF NOT EXISTS monetization_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key text NOT NULL REFERENCES monetization_source_settings(source_key),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'AFN' CHECK (currency ~ '^[A-Z]{3}$'),
  period_start date,
  period_end date,
  estimate_status text NOT NULL CHECK (estimate_status IN ('estimated','unconfirmed')),
  external_reference varchar(180),
  evidence_ref text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  recorded_by varchar(254) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start)
);
ALTER TABLE monetization_estimates ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS monetization_estimates_source_period_idx
  ON monetization_estimates(source_key, period_start DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS monetization_estimates_user_idx
  ON monetization_estimates(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS monetization_provider_connections (
  provider_key text PRIMARY KEY CHECK (provider_key IN ('afghanistan_gateway','admob')),
  provider_state text NOT NULL DEFAULT 'not_configured'
    CHECK (provider_state IN ('not_configured','configured','disabled')),
  enabled boolean NOT NULL DEFAULT false,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (enabled = false OR provider_state = 'configured')
);
INSERT INTO monetization_provider_connections(provider_key,provider_state,enabled,config)
VALUES ('afghanistan_gateway','not_configured',false,'{}'::jsonb),
       ('admob','not_configured',false,'{}'::jsonb)
ON CONFLICT (provider_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS monetization_runtime_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  payouts_enabled boolean NOT NULL DEFAULT false,
  transfers_enabled boolean NOT NULL DEFAULT false,
  withdrawable_enabled boolean NOT NULL DEFAULT false,
  bank_account_configured boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by varchar(254)
);
INSERT INTO monetization_runtime_settings(id,payouts_enabled,transfers_enabled,withdrawable_enabled,bank_account_configured)
VALUES (1,false,false,false,false)
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE VIEW wallet_balances AS
SELECT 'platform'::text AS wallet_type, NULL::uuid AS user_id, currency,
       COALESCE(sum(CASE WHEN entry_type='credit' THEN amount_minor ELSE -amount_minor END),0)::bigint AS confirmed_balance_minor
FROM wallet_ledger WHERE wallet_type='platform' GROUP BY currency
UNION ALL
SELECT 'user'::text AS wallet_type, user_id, currency,
       COALESCE(sum(CASE WHEN entry_type='credit' THEN amount_minor ELSE -amount_minor END),0)::bigint AS confirmed_balance_minor
FROM wallet_ledger WHERE wallet_type='user' GROUP BY user_id,currency;

CREATE OR REPLACE FUNCTION guard_monetization_transaction()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.status <> 'pending' THEN RAISE EXCEPTION 'transactions_must_start_pending'; END IF;
  ELSE
    IF OLD.status='confirmed' THEN
      IF ROW(NEW.source_key,NEW.gross_minor,NEW.platform_minor,NEW.user_minor,NEW.currency,NEW.user_id,NEW.external_reference,NEW.evidence_ref)
         IS DISTINCT FROM
         ROW(OLD.source_key,OLD.gross_minor,OLD.platform_minor,OLD.user_minor,OLD.currency,OLD.user_id,OLD.external_reference,OLD.evidence_ref)
      THEN RAISE EXCEPTION 'confirmed_transaction_is_immutable'; END IF;
      IF NEW.status <> 'confirmed' THEN RAISE EXCEPTION 'confirmed_transaction_is_immutable'; END IF;
    END IF;
    IF NEW.status='confirmed' AND OLD.status<>'confirmed'
       AND current_setting('app.monetization_confirm',true) IS DISTINCT FROM 'on'
    THEN RAISE EXCEPTION 'use_confirm_monetization_transaction'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS monetization_transaction_guard ON monetization_transactions;
CREATE TRIGGER monetization_transaction_guard
  BEFORE INSERT OR UPDATE ON monetization_transactions
  FOR EACH ROW EXECUTE FUNCTION guard_monetization_transaction();

CREATE OR REPLACE FUNCTION guard_wallet_ledger_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF current_setting('app.monetization_confirm',true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'wallet_ledger_entries_must_come_from_confirmed_transaction';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS wallet_ledger_insert_guard ON wallet_ledger;
CREATE TRIGGER wallet_ledger_insert_guard
  BEFORE INSERT ON wallet_ledger FOR EACH ROW EXECUTE FUNCTION guard_wallet_ledger_insert();

CREATE OR REPLACE FUNCTION prevent_payout_when_disabled()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE enabled_now boolean;
BEGIN
  SELECT payouts_enabled AND withdrawable_enabled AND bank_account_configured
    INTO enabled_now FROM monetization_runtime_settings WHERE id=1;
  IF COALESCE(enabled_now,false) IS NOT TRUE THEN RAISE EXCEPTION 'payouts_disabled'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS payout_requests_disabled_guard ON payout_requests;
CREATE TRIGGER payout_requests_disabled_guard
  BEFORE INSERT OR UPDATE OR DELETE ON payout_requests
  FOR EACH ROW EXECUTE FUNCTION prevent_payout_when_disabled();

CREATE OR REPLACE FUNCTION public.confirm_monetization_transaction(p_transaction_id uuid, p_verified_by text)
RETURNS TABLE(transaction_id uuid, transaction_status text, platform_minor bigint, user_minor bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t monetization_transactions%ROWTYPE; source_enabled boolean; v_provider_key text; provider_enabled boolean; provider_state text;
BEGIN
  SELECT * INTO t FROM monetization_transactions WHERE id=p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'transaction_not_found'; END IF;
  IF t.status='confirmed' THEN RETURN QUERY SELECT t.id,t.status::text,t.platform_minor,t.user_minor; RETURN; END IF;
  IF t.status <> 'pending' THEN RAISE EXCEPTION 'transaction_not_pending'; END IF;
  IF p_verified_by IS NULL OR length(trim(p_verified_by))<3 THEN RAISE EXCEPTION 'verifier_required'; END IF;
  IF t.external_reference IS NULL OR length(trim(t.external_reference))<6 THEN RAISE EXCEPTION 'external_reference_required'; END IF;
  IF t.evidence_ref IS NULL OR length(trim(t.evidence_ref))<8 THEN RAISE EXCEPTION 'evidence_required'; END IF;
  SELECT enabled INTO source_enabled FROM monetization_source_settings WHERE source_key=t.source_key;
  IF COALESCE(source_enabled,false) IS NOT TRUE THEN RAISE EXCEPTION 'monetization_source_disabled'; END IF;
  v_provider_key := CASE WHEN t.source_key IN ('ads_banner','ads_video') THEN 'admob' ELSE 'afghanistan_gateway' END;
  SELECT pc.enabled,pc.provider_state INTO provider_enabled,provider_state
    FROM monetization_provider_connections pc WHERE pc.provider_key=v_provider_key;
  IF COALESCE(provider_enabled,false) IS NOT TRUE OR provider_state <> 'configured'
    THEN RAISE EXCEPTION 'monetization_provider_not_configured'; END IF;
  IF t.user_minor>0 AND t.user_id IS NULL THEN RAISE EXCEPTION 'beneficiary_required_for_user_share'; END IF;
  PERFORM set_config('app.monetization_confirm','on',true);
  IF t.platform_minor>0 THEN
    INSERT INTO wallet_ledger(transaction_id,wallet_type,user_id,amount_minor,entry_type,currency)
    VALUES(t.id,'platform',NULL,t.platform_minor,'credit',t.currency) ON CONFLICT DO NOTHING;
  END IF;
  IF t.user_minor>0 THEN
    INSERT INTO wallet_ledger(transaction_id,wallet_type,user_id,amount_minor,entry_type,currency)
    VALUES(t.id,'user',t.user_id,t.user_minor,'credit',t.currency) ON CONFLICT DO NOTHING;
  END IF;
  UPDATE monetization_transactions
    SET status='confirmed',verified_by=lower(trim(p_verified_by)),verified_at=now()
    WHERE id=t.id RETURNING * INTO t;
  PERFORM set_config('app.monetization_confirm','off',true);
  RETURN QUERY SELECT t.id,t.status::text,t.platform_minor,t.user_minor;
END $$;

CREATE OR REPLACE VIEW wallet_admin_summary AS
SELECT currency,
       COALESCE(sum(CASE WHEN wallet_type='platform' AND entry_type='credit' THEN amount_minor WHEN wallet_type='platform' AND entry_type='debit' THEN -amount_minor ELSE 0 END),0)::bigint AS platform_confirmed_minor,
       COALESCE(sum(CASE WHEN wallet_type='user' AND entry_type='credit' THEN amount_minor WHEN wallet_type='user' AND entry_type='debit' THEN -amount_minor ELSE 0 END),0)::bigint AS users_confirmed_minor
FROM wallet_ledger GROUP BY currency;
