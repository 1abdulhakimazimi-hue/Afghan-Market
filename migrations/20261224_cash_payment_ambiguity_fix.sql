-- QA-only hardening: qualify columns that collide with RETURNS TABLE output variables.
-- This migration is applied only to qa/monetization-ledger-2026-12-24 and its Neon QA branch.

CREATE OR REPLACE FUNCTION public.create_cash_payment_request(
 p_cash_request_id uuid,p_transaction_id uuid,p_buyer_user_id uuid,p_source_key text,
 p_order_reference text,p_order_description text,p_amount_minor bigint,p_currency text,
 p_beneficiary_user_id uuid,p_idempotency_key text,p_buyer_email text
) RETURNS TABLE(cash_request_id uuid,transaction_id uuid,source_key text,order_reference text,
 amount_minor bigint,currency text,status text,created_at timestamptz,platform_minor bigint,user_minor bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c cash_payment_requests%ROWTYPE; t monetization_transactions%ROWTYPE;
 source_enabled boolean; user_bps integer; user_share bigint; platform_share bigint;
BEGIN
 IF p_source_key NOT IN ('app_sale_commission','featured_listing','subscription','business_promotion','paid_service','affiliate')
    OR p_amount_minor IS NULL OR p_amount_minor<=0 OR p_amount_minor>1000000000000
    OR p_currency<>'AFN' OR p_order_reference IS NULL OR length(trim(p_order_reference))<4
    OR length(trim(p_order_reference))>180 OR p_order_description IS NULL
    OR length(trim(p_order_description))<3 OR length(trim(p_idempotency_key))<8
 THEN RAISE EXCEPTION 'cash_request_fields_invalid'; END IF;
 SELECT ms.enabled,ms.user_bps INTO source_enabled,user_bps
 FROM public.monetization_source_settings AS ms WHERE ms.source_key=p_source_key;
 IF COALESCE(source_enabled,false) IS NOT TRUE THEN RAISE EXCEPTION 'cash_revenue_source_disabled'; END IF;
 IF COALESCE(user_bps,0)>0 AND p_beneficiary_user_id IS NULL THEN RAISE EXCEPTION 'cash_beneficiary_required'; END IF;
 IF p_beneficiary_user_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM public.users AS u WHERE u.id=p_beneficiary_user_id AND u.status='active')
 THEN RAISE EXCEPTION 'cash_beneficiary_invalid'; END IF;
 IF p_source_key='affiliate' AND NOT EXISTS
  (SELECT 1 FROM public.affiliate_referrals AS ar WHERE ar.referrer_user_id=p_beneficiary_user_id
   AND ar.referred_user_id=p_buyer_user_id AND ar.status='pending')
 THEN RAISE EXCEPTION 'cash_affiliate_referral_invalid'; END IF;
 SELECT c0.* INTO c FROM public.cash_payment_requests AS c0
 WHERE c0.idempotency_key=p_idempotency_key LIMIT 1;
 IF FOUND THEN
  IF c.buyer_user_id<>p_buyer_user_id OR c.source_key<>p_source_key OR c.order_reference<>p_order_reference
     OR c.amount_minor<>p_amount_minor OR c.currency<>p_currency OR c.beneficiary_user_id IS DISTINCT FROM p_beneficiary_user_id
  THEN RAISE EXCEPTION 'cash_idempotency_conflict'; END IF;
  SELECT t0.* INTO t FROM public.monetization_transactions AS t0 WHERE t0.id=c.transaction_id;
  RETURN QUERY SELECT c.id,t.id,c.source_key,c.order_reference::text,c.amount_minor,c.currency::text,c.status::text,c.created_at,t.platform_minor,t.user_minor;
  RETURN;
 END IF;
 SELECT c0.* INTO c FROM public.cash_payment_requests AS c0
 WHERE c0.buyer_user_id=p_buyer_user_id AND c0.source_key=p_source_key AND c0.order_reference=p_order_reference
   AND c0.status IN ('requested','evidence_submitted','received') LIMIT 1;
 IF FOUND THEN
  IF c.amount_minor<>p_amount_minor OR c.currency<>p_currency OR c.beneficiary_user_id IS DISTINCT FROM p_beneficiary_user_id
  THEN RAISE EXCEPTION 'cash_order_already_requested_with_different_amount'; END IF;
  SELECT t0.* INTO t FROM public.monetization_transactions AS t0 WHERE t0.id=c.transaction_id;
  RETURN QUERY SELECT c.id,t.id,c.source_key,c.order_reference::text,c.amount_minor,c.currency::text,c.status::text,c.created_at,t.platform_minor,t.user_minor;
  RETURN;
 END IF;
 user_share:=floor(p_amount_minor*COALESCE(user_bps,0)::numeric/10000)::bigint;
 platform_share:=p_amount_minor-user_share;
 INSERT INTO public.monetization_transactions(id,idempotency_key,source_key,status,gross_minor,platform_minor,user_minor,currency,user_id,
  external_reference,evidence_ref,description,metadata,created_by)
 VALUES(p_transaction_id,p_idempotency_key,p_source_key,'pending',p_amount_minor,platform_share,user_share,p_currency,
  p_beneficiary_user_id,'CASH-'||upper(p_cash_request_id::text),'cash-pending:'||p_cash_request_id::text,
  p_order_description,jsonb_build_object('payment_method','cash_in_person','cash_request_id',p_cash_request_id,
  'buyer_user_id',p_buyer_user_id,'order_reference',p_order_reference),lower(trim(p_buyer_email)));
 INSERT INTO public.cash_payment_requests(id,buyer_user_id,source_key,order_reference,order_description,amount_minor,currency,
  beneficiary_user_id,idempotency_key,transaction_id)
 VALUES(p_cash_request_id,p_buyer_user_id,p_source_key,p_order_reference,p_order_description,p_amount_minor,p_currency,
  p_beneficiary_user_id,p_idempotency_key,p_transaction_id) RETURNING * INTO c;
 SELECT t0.* INTO t FROM public.monetization_transactions AS t0 WHERE t0.id=p_transaction_id;
 RETURN QUERY SELECT c.id,t.id,c.source_key,c.order_reference::text,c.amount_minor,c.currency::text,c.status::text,c.created_at,t.platform_minor,t.user_minor;
END
$function$;
REVOKE ALL ON FUNCTION public.create_cash_payment_request(uuid,uuid,uuid,text,text,text,bigint,text,uuid,text,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.attach_cash_payment_evidence(
 p_cash_request_id uuid,p_user_id uuid,p_file_bytes bytea,p_mime text,p_filename text,p_sha256 text
) RETURNS TABLE(cash_request_id uuid,status text,evidence_sha256 char(64))
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c cash_payment_requests%ROWTYPE;
BEGIN
 SELECT c0.* INTO c FROM public.cash_payment_requests AS c0
 WHERE c0.id=p_cash_request_id AND c0.buyer_user_id=p_user_id FOR UPDATE;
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
 UPDATE public.cash_payment_requests AS cr SET evidence_bytes=p_file_bytes,evidence_mime=p_mime,
  evidence_filename=left(regexp_replace(p_filename,'[^A-Za-z0-9._-]','','g'),180),
  evidence_sha256=p_sha256,evidence_uploaded_at=now(),status='evidence_submitted',updated_at=now()
 WHERE cr.id=c.id RETURNING cr.* INTO c;
 UPDATE public.monetization_transactions AS mt SET evidence_ref='cash-proof:'||p_sha256,
  metadata=mt.metadata||jsonb_build_object('cash_evidence_sha256',p_sha256,'cash_evidence_mime',p_mime)
 WHERE mt.id=c.transaction_id AND mt.status='pending';
 PERFORM set_config('app.cash_evidence_upload','off',true);
 RETURN QUERY SELECT c.id,c.status,c.evidence_sha256;
END
$function$;
REVOKE ALL ON FUNCTION public.attach_cash_payment_evidence(uuid,uuid,bytea,text,text,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.reject_cash_payment(p_cash_request_id uuid,p_manager_email text,p_reason text)
RETURNS TABLE(cash_request_id uuid,transaction_id uuid,status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c cash_payment_requests%ROWTYPE;
BEGIN
 SELECT cr.* INTO c FROM public.cash_payment_requests AS cr WHERE cr.id=p_cash_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'cash_request_not_found'; END IF;
 IF c.status='rejected' THEN RETURN QUERY SELECT c.id,c.transaction_id,c.status; RETURN; END IF;
 IF c.status<>'requested' AND c.status<>'evidence_submitted' THEN RAISE EXCEPTION 'cash_request_not_rejectable'; END IF;
 IF p_manager_email IS NULL OR length(trim(p_manager_email))<5 OR p_reason IS NULL OR length(trim(p_reason))<3
 THEN RAISE EXCEPTION 'manager_and_rejection_reason_required'; END IF;
 PERFORM set_config('app.monetization_confirm','on',true);
 PERFORM set_config('app.cash_payment_review','on',true);
 UPDATE public.monetization_transactions AS mt SET status='rejected',verified_by=lower(trim(p_manager_email)),verified_at=now(),
  metadata=mt.metadata||jsonb_build_object('payment_method','cash_in_person','cash_rejected',true)
 WHERE mt.id=c.transaction_id AND mt.status='pending';
 UPDATE public.cash_payment_requests AS cr SET status='rejected',rejection_reason=left(trim(p_reason),500),updated_at=now()
 WHERE cr.id=c.id RETURNING cr.* INTO c;
 PERFORM set_config('app.monetization_confirm','off',true);
 PERFORM set_config('app.cash_payment_review','off',true);
 RETURN QUERY SELECT c.id,c.transaction_id,c.status;
END
$function$;
REVOKE ALL ON FUNCTION public.reject_cash_payment(uuid,text,text) FROM PUBLIC;
