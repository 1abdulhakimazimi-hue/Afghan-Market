-- In-person cash collection for Afghan Market. QA branch only.
-- No payment is confirmed until an authenticated manager explicitly confirms physical receipt.
CREATE TABLE IF NOT EXISTS cash_payment_requests (
 id uuid PRIMARY KEY,
 buyer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 source_key text NOT NULL CHECK (source_key IN ('app_sale_commission','featured_listing','subscription','business_promotion','paid_service','affiliate')),
 order_reference varchar(180) NOT NULL,
 order_description varchar(500) NOT NULL,
 amount_minor bigint NOT NULL CHECK (amount_minor > 0),
 currency char(3) NOT NULL DEFAULT 'AFN' CHECK (currency='AFN'),
 beneficiary_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
 idempotency_key varchar(180) NOT NULL UNIQUE,
 transaction_id uuid NOT NULL UNIQUE REFERENCES monetization_transactions(id) ON DELETE RESTRICT,
 status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','evidence_submitted','received','rejected')),
 evidence_bytes bytea,
 evidence_mime varchar(64),
 evidence_filename varchar(180),
 evidence_sha256 char(64) UNIQUE,
 evidence_uploaded_at timestamptz,
 manager_received_confirmed boolean NOT NULL DEFAULT false,
 manager_confirmed_by varchar(254),
 manager_confirmed_at timestamptz,
 rejection_reason varchar(500),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((evidence_bytes IS NULL AND evidence_mime IS NULL AND evidence_sha256 IS NULL) OR
        (evidence_bytes IS NOT NULL AND evidence_mime IN ('image/jpeg','image/png','image/webp','application/pdf') AND evidence_sha256 ~ '^[0-9a-f]{64}$')),
 CHECK (status <> 'received' OR (manager_received_confirmed=true AND manager_confirmed_by IS NOT NULL AND manager_confirmed_at IS NOT NULL AND evidence_bytes IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS cash_payment_requests_buyer_idx ON cash_payment_requests(buyer_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS cash_payment_requests_status_idx ON cash_payment_requests(status,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS cash_payment_order_once_idx
 ON cash_payment_requests(buyer_user_id,source_key,order_reference)
 WHERE status IN ('requested','evidence_submitted','received');

CREATE OR REPLACE FUNCTION guard_cash_payment_request()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'cash_payment_request_delete_forbidden'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'requested' OR NEW.evidence_bytes IS NOT NULL OR NEW.manager_received_confirmed THEN
   RAISE EXCEPTION 'cash_request_must_start_without_evidence_or_confirmation';
  END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.id,NEW.buyer_user_id,NEW.source_key,NEW.order_reference,NEW.amount_minor,NEW.currency,
        NEW.beneficiary_user_id,NEW.idempotency_key,NEW.transaction_id,NEW.created_at)
    IS DISTINCT FROM
    ROW(OLD.id,OLD.buyer_user_id,OLD.source_key,OLD.order_reference,OLD.amount_minor,OLD.currency,
        OLD.beneficiary_user_id,OLD.idempotency_key,OLD.transaction_id,OLD.created_at)
 THEN RAISE EXCEPTION 'cash_request_core_fields_immutable'; END IF;
 IF ROW(NEW.evidence_bytes,NEW.evidence_mime,NEW.evidence_filename,NEW.evidence_sha256,NEW.evidence_uploaded_at)
    IS DISTINCT FROM
    ROW(OLD.evidence_bytes,OLD.evidence_mime,OLD.evidence_filename,OLD.evidence_sha256,OLD.evidence_uploaded_at)
    AND current_setting('app.cash_evidence_upload',true) IS DISTINCT FROM 'on'
 THEN RAISE EXCEPTION 'cash_evidence_upload_context_required'; END IF;
 IF ROW(NEW.status,NEW.manager_received_confirmed,NEW.manager_confirmed_by,NEW.manager_confirmed_at,NEW.rejection_reason)
    IS DISTINCT FROM
    ROW(OLD.status,OLD.manager_received_confirmed,OLD.manager_confirmed_by,OLD.manager_confirmed_at,OLD.rejection_reason)
    AND NOT (current_setting('app.cash_payment_review',true)='on'
      OR (current_setting('app.cash_evidence_upload',true)='on' AND OLD.status='requested' AND NEW.status='evidence_submitted'))
 THEN RAISE EXCEPTION 'cash_payment_manager_review_required'; END IF;
 IF OLD.status IN ('received','rejected') AND NEW IS DISTINCT FROM OLD
 THEN RAISE EXCEPTION 'cash_payment_terminal_state_immutable'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cash_payment_request_guard ON cash_payment_requests;
CREATE TRIGGER cash_payment_request_guard BEFORE INSERT OR UPDATE OR DELETE ON cash_payment_requests
 FOR EACH ROW EXECUTE FUNCTION guard_cash_payment_request();

CREATE OR REPLACE FUNCTION confirm_cash_payment(p_cash_request_id uuid,p_manager_email text,p_cash_received_confirmed boolean)
RETURNS TABLE(cash_request_id uuid,transaction_id uuid,transaction_status text,platform_minor bigint,user_minor bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c cash_payment_requests%ROWTYPE; t monetization_transactions%ROWTYPE; enabled_source boolean;
BEGIN
 SELECT * INTO c FROM cash_payment_requests WHERE id=p_cash_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'cash_request_not_found'; END IF;
 IF c.status='received' THEN
  SELECT * INTO t FROM monetization_transactions WHERE id=c.transaction_id;
  RETURN QUERY SELECT c.id,t.id,t.status,t.platform_minor,t.user_minor; RETURN;
 END IF;
 IF c.status<>'evidence_submitted' OR c.evidence_bytes IS NULL OR c.evidence_sha256 IS NULL
 THEN RAISE EXCEPTION 'cash_evidence_required'; END IF;
 IF p_cash_received_confirmed IS NOT TRUE THEN RAISE EXCEPTION 'physical_cash_receipt_confirmation_required'; END IF;
 IF p_manager_email IS NULL OR length(trim(p_manager_email))<5 THEN RAISE EXCEPTION 'manager_identity_required'; END IF;
 SELECT * INTO t FROM monetization_transactions WHERE id=c.transaction_id FOR UPDATE;
 IF NOT FOUND OR t.status<>'pending' OR t.source_key<>c.source_key OR t.gross_minor<>c.amount_minor OR t.currency<>c.currency
 THEN RAISE EXCEPTION 'cash_transaction_mismatch'; END IF;
 SELECT enabled INTO enabled_source FROM monetization_source_settings WHERE source_key=c.source_key;
 IF COALESCE(enabled_source,false) IS NOT TRUE THEN RAISE EXCEPTION 'cash_revenue_source_disabled'; END IF;
 IF t.evidence_ref<>'cash-proof:'||c.evidence_sha256 OR t.metadata->>'cash_request_id'<>c.id::text
 THEN RAISE EXCEPTION 'cash_evidence_binding_mismatch'; END IF;
 IF t.user_minor>0 AND (t.user_id IS NULL OR t.user_id<>c.beneficiary_user_id)
 THEN RAISE EXCEPTION 'cash_beneficiary_mismatch'; END IF;
 PERFORM set_config('app.monetization_confirm','on',true);
 PERFORM set_config('app.cash_payment_review','on',true);
 IF t.platform_minor>0 THEN
  INSERT INTO wallet_ledger(transaction_id,wallet_type,user_id,amount_minor,entry_type,currency)
  VALUES(t.id,'platform',NULL,t.platform_minor,'credit',t.currency) ON CONFLICT DO NOTHING;
 END IF;
 IF t.user_minor>0 THEN
  INSERT INTO wallet_ledger(transaction_id,wallet_type,user_id,amount_minor,entry_type,currency)
  VALUES(t.id,'user',t.user_id,t.user_minor,'credit',t.currency) ON CONFLICT DO NOTHING;
 END IF;
 UPDATE monetization_transactions SET status='confirmed',verified_by=lower(trim(p_manager_email)),verified_at=now(),
  metadata=metadata||jsonb_build_object('payment_method','cash_in_person','cash_request_id',c.id,'cash_received_confirmed',true,'cash_evidence_sha256',c.evidence_sha256)
 WHERE id=t.id RETURNING * INTO t;
 UPDATE cash_payment_requests SET status='received',manager_received_confirmed=true,
  manager_confirmed_by=lower(trim(p_manager_email)),manager_confirmed_at=now(),updated_at=now()
 WHERE id=c.id RETURNING * INTO c;
 PERFORM set_config('app.monetization_confirm','off',true);
 PERFORM set_config('app.cash_payment_review','off',true);
 RETURN QUERY SELECT c.id,t.id,t.status,t.platform_minor,t.user_minor;
END $$;
REVOKE ALL ON FUNCTION confirm_cash_payment(uuid,text,boolean) FROM PUBLIC;

CREATE OR REPLACE FUNCTION reject_cash_payment(p_cash_request_id uuid,p_manager_email text,p_reason text)
RETURNS TABLE(cash_request_id uuid,transaction_id uuid,status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c cash_payment_requests%ROWTYPE;
BEGIN
 SELECT * INTO c FROM cash_payment_requests WHERE id=p_cash_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'cash_request_not_found'; END IF;
 IF c.status='rejected' THEN RETURN QUERY SELECT c.id,c.transaction_id,c.status; RETURN; END IF;
 IF c.status<>'requested' AND c.status<>'evidence_submitted' THEN RAISE EXCEPTION 'cash_request_not_rejectable'; END IF;
 IF p_manager_email IS NULL OR length(trim(p_manager_email))<5 OR p_reason IS NULL OR length(trim(p_reason))<3
 THEN RAISE EXCEPTION 'manager_and_rejection_reason_required'; END IF;
 PERFORM set_config('app.monetization_confirm','on',true);
 PERFORM set_config('app.cash_payment_review','on',true);
 UPDATE monetization_transactions SET status='rejected',verified_by=lower(trim(p_manager_email)),verified_at=now(),
  metadata=metadata||jsonb_build_object('payment_method','cash_in_person','cash_rejected',true)
 WHERE id=c.transaction_id AND status='pending';
 UPDATE cash_payment_requests SET status='rejected',rejection_reason=left(trim(p_reason),500),updated_at=now()
 WHERE id=c.id RETURNING * INTO c;
 PERFORM set_config('app.monetization_confirm','off',true);
 PERFORM set_config('app.cash_payment_review','off',true);
 RETURN QUERY SELECT c.id,c.transaction_id,c.status;
END $$;
REVOKE ALL ON FUNCTION reject_cash_payment(uuid,text,text) FROM PUBLIC;

-- Enable only sources that can be paid and verified in person.
-- AdMob network income (ads_banner/ads_video) and all provider-backed withdrawals remain disabled.
UPDATE monetization_source_settings
 SET enabled=true,updated_at=now(),updated_by='qa-cash-payment-bootstrap'
 WHERE source_key IN ('app_sale_commission','featured_listing','subscription','business_promotion','paid_service','affiliate');
UPDATE monetization_source_settings
 SET enabled=false,updated_at=now(),updated_by='qa-cash-payment-bootstrap'
 WHERE source_key IN ('ads_banner','ads_video');

CREATE OR REPLACE FUNCTION attach_cash_payment_evidence(
 p_cash_request_id uuid,p_user_id uuid,p_file_bytes bytea,p_mime text,p_filename text,p_sha256 text
) RETURNS TABLE(cash_request_id uuid,status text,evidence_sha256 char(64))
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c cash_payment_requests%ROWTYPE;
BEGIN
 SELECT * INTO c FROM cash_payment_requests WHERE id=p_cash_request_id AND buyer_user_id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'cash_request_not_found'; END IF;
 IF c.status='evidence_submitted' AND c.evidence_sha256=p_sha256 THEN
  RETURN QUERY SELECT c.id,c.status,c.evidence_sha256; RETURN;
 END IF;
 IF c.status<>'requested' THEN RAISE EXCEPTION 'cash_evidence_not_uploadable'; END IF;
 IF p_file_bytes IS NULL OR octet_length(p_file_bytes)<8 OR octet_length(p_file_bytes)>2097152
 THEN RAISE EXCEPTION 'cash_evidence_size_invalid'; END IF;
 IF p_mime NOT IN ('image/jpeg','image/png','image/webp','application/pdf')
    OR p_sha256 !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'cash_evidence_type_invalid'; END IF;
 PERFORM set_config('app.cash_evidence_upload','on',true);
 UPDATE cash_payment_requests SET evidence_bytes=p_file_bytes,evidence_mime=p_mime,
  evidence_filename=left(regexp_replace(p_filename,'[^A-Za-z0-9._-]','','g'),180),
  evidence_sha256=p_sha256,evidence_uploaded_at=now(),status='evidence_submitted',updated_at=now()
 WHERE id=c.id RETURNING * INTO c;
 UPDATE monetization_transactions SET evidence_ref='cash-proof:'||p_sha256,
  metadata=metadata||jsonb_build_object('cash_evidence_sha256',p_sha256,'cash_evidence_mime',p_mime)
 WHERE id=c.transaction_id AND status='pending';
 PERFORM set_config('app.cash_evidence_upload','off',true);
 RETURN QUERY SELECT c.id,c.status,c.evidence_sha256;
END $$;
REVOKE ALL ON FUNCTION attach_cash_payment_evidence(uuid,uuid,bytea,text,text,text) FROM PUBLIC;


CREATE OR REPLACE FUNCTION create_cash_payment_request(
 p_cash_request_id uuid,p_transaction_id uuid,p_buyer_user_id uuid,p_source_key text,
 p_order_reference text,p_order_description text,p_amount_minor bigint,p_currency text,
 p_beneficiary_user_id uuid,p_idempotency_key text,p_buyer_email text
) RETURNS TABLE(cash_request_id uuid,transaction_id uuid,source_key text,order_reference text,
 amount_minor bigint,currency text,status text,created_at timestamptz,platform_minor bigint,user_minor bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c cash_payment_requests%ROWTYPE; t monetization_transactions%ROWTYPE;
 source_enabled boolean; user_bps integer; user_share bigint; platform_share bigint;
BEGIN
 IF p_source_key NOT IN ('app_sale_commission','featured_listing','subscription','business_promotion','paid_service','affiliate')
    OR p_amount_minor IS NULL OR p_amount_minor<=0 OR p_amount_minor>1000000000000
    OR p_currency<>'AFN' OR p_order_reference IS NULL OR length(trim(p_order_reference))<4
    OR length(trim(p_order_reference))>180 OR p_order_description IS NULL
    OR length(trim(p_order_description))<3 OR length(trim(p_idempotency_key))<8
 THEN RAISE EXCEPTION 'cash_request_fields_invalid'; END IF;
 SELECT enabled,monetization_source_settings.user_bps INTO source_enabled,user_bps
 FROM monetization_source_settings WHERE source_key=p_source_key;
 IF COALESCE(source_enabled,false) IS NOT TRUE THEN RAISE EXCEPTION 'cash_revenue_source_disabled'; END IF;
 IF COALESCE(user_bps,0)>0 AND p_beneficiary_user_id IS NULL THEN RAISE EXCEPTION 'cash_beneficiary_required'; END IF;
 IF p_beneficiary_user_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM users WHERE id=p_beneficiary_user_id AND status='active')
 THEN RAISE EXCEPTION 'cash_beneficiary_invalid'; END IF;
 IF p_source_key='affiliate' AND NOT EXISTS
  (SELECT 1 FROM affiliate_referrals WHERE referrer_user_id=p_beneficiary_user_id
   AND referred_user_id=p_buyer_user_id AND status='pending')
 THEN RAISE EXCEPTION 'cash_affiliate_referral_invalid'; END IF;
 SELECT * INTO c FROM cash_payment_requests WHERE idempotency_key=p_idempotency_key LIMIT 1;
 IF FOUND THEN
  IF c.buyer_user_id<>p_buyer_user_id OR c.source_key<>p_source_key OR c.order_reference<>p_order_reference
     OR c.amount_minor<>p_amount_minor OR c.currency<>p_currency OR c.beneficiary_user_id IS DISTINCT FROM p_beneficiary_user_id
  THEN RAISE EXCEPTION 'cash_idempotency_conflict'; END IF;
  SELECT * INTO t FROM monetization_transactions WHERE id=c.transaction_id;
  RETURN QUERY SELECT c.id,t.id,c.source_key,c.order_reference,c.amount_minor,c.currency,c.status,c.created_at,t.platform_minor,t.user_minor;
  RETURN;
 END IF;
 SELECT * INTO c FROM cash_payment_requests
 WHERE buyer_user_id=p_buyer_user_id AND source_key=p_source_key AND order_reference=p_order_reference
   AND status IN ('requested','evidence_submitted','received') LIMIT 1;
 IF FOUND THEN
  IF c.amount_minor<>p_amount_minor OR c.currency<>p_currency OR c.beneficiary_user_id IS DISTINCT FROM p_beneficiary_user_id
  THEN RAISE EXCEPTION 'cash_order_already_requested_with_different_amount'; END IF;
  SELECT * INTO t FROM monetization_transactions WHERE id=c.transaction_id;
  RETURN QUERY SELECT c.id,t.id,c.source_key,c.order_reference,c.amount_minor,c.currency,c.status,c.created_at,t.platform_minor,t.user_minor;
  RETURN;
 END IF;
 user_share:=floor(p_amount_minor*COALESCE(user_bps,0)::numeric/10000)::bigint;
 platform_share:=p_amount_minor-user_share;
 INSERT INTO monetization_transactions(id,idempotency_key,source_key,status,gross_minor,platform_minor,user_minor,currency,user_id,
  external_reference,evidence_ref,description,metadata,created_by)
 VALUES(p_transaction_id,p_idempotency_key,p_source_key,'pending',p_amount_minor,platform_share,user_share,p_currency,
  p_beneficiary_user_id,'CASH-'||upper(p_cash_request_id::text),'cash-pending:'||p_cash_request_id::text,
  p_order_description,jsonb_build_object('payment_method','cash_in_person','cash_request_id',p_cash_request_id,
  'buyer_user_id',p_buyer_user_id,'order_reference',p_order_reference),lower(trim(p_buyer_email)));
 INSERT INTO cash_payment_requests(id,buyer_user_id,source_key,order_reference,order_description,amount_minor,currency,
  beneficiary_user_id,idempotency_key,transaction_id)
 VALUES(p_cash_request_id,p_buyer_user_id,p_source_key,p_order_reference,p_order_description,p_amount_minor,p_currency,
  p_beneficiary_user_id,p_idempotency_key,p_transaction_id)
 RETURNING * INTO c;
 SELECT * INTO t FROM monetization_transactions WHERE id=p_transaction_id;
 RETURN QUERY SELECT c.id,t.id,c.source_key,c.order_reference,c.amount_minor,c.currency,c.status,c.created_at,t.platform_minor,t.user_minor;
END $$;
REVOKE ALL ON FUNCTION create_cash_payment_request(uuid,uuid,uuid,text,text,text,bigint,text,uuid,text,text) FROM PUBLIC;

