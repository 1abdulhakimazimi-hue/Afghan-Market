-- Enforce that payout state changes can only be made after a verified provider event.
CREATE OR REPLACE FUNCTION guard_turkish_payout_request()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  cfg monetization_runtime_settings%ROWTYPE;
  provider payout_provider_connections%ROWTYPE;
  method_row payout_methods%ROWTYPE;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'payout_request_delete_forbidden'; END IF;
  SELECT * INTO cfg FROM monetization_runtime_settings WHERE id=1;
  IF NOT FOUND OR cfg.payouts_enabled IS NOT TRUE OR cfg.turkish_card_payouts_enabled IS NOT TRUE
     OR cfg.withdrawable_enabled IS NOT TRUE OR cfg.bank_account_configured IS NOT TRUE
  THEN RAISE EXCEPTION 'payouts_disabled'; END IF;

  SELECT * INTO provider FROM payout_provider_connections
   WHERE provider_key=NEW.provider_key AND enabled=true AND provider_state='configured'
     AND source_country='AF' AND destination_country='TR' AND payout_method='card'
     AND destination_market_verified=true AND origin_market_verified=true
     AND merchant_kyb_approved=true AND card_tokenization_verified=true
     AND ownership_verification_verified=true AND webhook_signature_verified=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'turkish_card_provider_not_verified'; END IF;

  IF TG_OP='INSERT' THEN
    IF NEW.status<>'pending' THEN RAISE EXCEPTION 'payout_request_must_start_pending'; END IF;
    SELECT * INTO method_row FROM payout_methods
     WHERE id=NEW.payout_method_id AND user_id=NEW.user_id AND provider_key=NEW.provider_key
       AND method_type='turkish_bank_card' AND country_code='TR'
       AND method_status='verified' AND ownership_status='verified' AND eligibility_status='eligible';
    IF NOT FOUND THEN RAISE EXCEPTION 'turkish_card_not_verified_for_user'; END IF;
    IF NEW.destination_type<>'turkish_bank_card' OR NEW.destination_hint<>method_row.card_last4
       OR NEW.payout_currency<>'TRY' THEN RAISE EXCEPTION 'invalid_turkish_card_destination'; END IF;
    IF NEW.fee_minor IS NULL OR NEW.net_amount_minor IS NULL OR NEW.exchange_rate IS NULL
       OR NEW.payout_amount_minor IS NULL OR NEW.exchange_rate<=0
       OR NEW.net_amount_minor+NEW.fee_minor<>NEW.amount_minor
    THEN RAISE EXCEPTION 'provider_quote_required'; END IF;
  ELSE
    IF current_setting('app.payout_provider_update',true) IS DISTINCT FROM 'on'
    THEN RAISE EXCEPTION 'payout_update_requires_verified_provider_event'; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM payout_provider_events e
       WHERE e.provider_key=NEW.provider_key AND e.payout_request_id=NEW.id
         AND e.signature_verified=true AND e.processed_at IS NOT NULL
    ) THEN RAISE EXCEPTION 'verified_payout_event_required'; END IF;
    IF NEW.status='paid' AND NOT EXISTS (
      SELECT 1 FROM payout_provider_events e
       WHERE e.provider_key=NEW.provider_key AND e.payout_request_id=NEW.id
         AND e.event_type='payout.succeeded' AND e.signature_verified=true AND e.processed_at IS NOT NULL
    ) THEN RAISE EXCEPTION 'successful_payout_webhook_required'; END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS payout_requests_disabled_guard ON payout_requests;
CREATE TRIGGER payout_requests_provider_guard
BEFORE INSERT OR UPDATE OR DELETE ON payout_requests
FOR EACH ROW EXECUTE FUNCTION guard_turkish_payout_request();
