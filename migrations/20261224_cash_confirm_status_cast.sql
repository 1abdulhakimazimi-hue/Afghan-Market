-- QA-only fix: normalize transaction status to the declared TEXT return type.
-- Safe to re-run; CREATE OR REPLACE preserves the existing function ACL and owner.
CREATE OR REPLACE FUNCTION public.confirm_cash_payment(
 p_cash_request_id uuid,
 p_manager_email text,
 p_cash_received_confirmed boolean
)
RETURNS TABLE(
 cash_request_id uuid,
 transaction_id uuid,
 transaction_status text,
 platform_minor bigint,
 user_minor bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
 c public.cash_payment_requests%ROWTYPE;
 t public.monetization_transactions%ROWTYPE;
 enabled_source boolean;
BEGIN
 SELECT * INTO c FROM public.cash_payment_requests WHERE id=p_cash_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'cash_request_not_found'; END IF;
 IF c.status='received' THEN
  SELECT * INTO t FROM public.monetization_transactions WHERE id=c.transaction_id;
  RETURN QUERY SELECT c.id,t.id,t.status::text,t.platform_minor,t.user_minor;
  RETURN;
 END IF;
 IF c.status<>'evidence_submitted' OR c.evidence_bytes IS NULL OR c.evidence_sha256 IS NULL
 THEN RAISE EXCEPTION 'cash_evidence_required'; END IF;
 IF p_cash_received_confirmed IS NOT TRUE THEN RAISE EXCEPTION 'physical_cash_receipt_confirmation_required'; END IF;
 IF p_manager_email IS NULL OR length(trim(p_manager_email))<5 THEN RAISE EXCEPTION 'manager_identity_required'; END IF;
 SELECT * INTO t FROM public.monetization_transactions WHERE id=c.transaction_id FOR UPDATE;
 IF NOT FOUND OR t.status<>'pending' OR t.source_key<>c.source_key OR t.gross_minor<>c.amount_minor OR t.currency<>c.currency
 THEN RAISE EXCEPTION 'cash_transaction_mismatch'; END IF;
 SELECT enabled INTO enabled_source FROM public.monetization_source_settings WHERE source_key=c.source_key;
 IF COALESCE(enabled_source,false) IS NOT TRUE THEN RAISE EXCEPTION 'cash_revenue_source_disabled'; END IF;
 IF t.evidence_ref<>'cash-proof:'||c.evidence_sha256 OR t.metadata->>'cash_request_id'<>c.id::text
 THEN RAISE EXCEPTION 'cash_evidence_binding_mismatch'; END IF;
 IF t.user_minor>0 AND (t.user_id IS NULL OR t.user_id<>c.beneficiary_user_id)
 THEN RAISE EXCEPTION 'cash_beneficiary_mismatch'; END IF;
 PERFORM set_config('app.monetization_confirm','on',true);
 PERFORM set_config('app.cash_payment_review','on',true);
 IF t.platform_minor>0 THEN
  INSERT INTO public.wallet_ledger(transaction_id,wallet_type,user_id,amount_minor,entry_type,currency)
  VALUES(t.id,'platform',NULL,t.platform_minor,'credit',t.currency) ON CONFLICT DO NOTHING;
 END IF;
 IF t.user_minor>0 THEN
  INSERT INTO public.wallet_ledger(transaction_id,wallet_type,user_id,amount_minor,entry_type,currency)
  VALUES(t.id,'user',t.user_id,t.user_minor,'credit',t.currency) ON CONFLICT DO NOTHING;
 END IF;
 UPDATE public.monetization_transactions SET status='confirmed',verified_by=lower(trim(p_manager_email)),verified_at=now(),
  metadata=metadata||jsonb_build_object('payment_method','cash_in_person','cash_request_id',c.id,'cash_received_confirmed',true,'cash_evidence_sha256',c.evidence_sha256)
 WHERE id=t.id RETURNING * INTO t;
 UPDATE public.cash_payment_requests SET status='received',manager_received_confirmed=true,
  manager_confirmed_by=lower(trim(p_manager_email)),manager_confirmed_at=now(),updated_at=now()
 WHERE id=c.id RETURNING * INTO c;
 PERFORM set_config('app.monetization_confirm','off',true);
 PERFORM set_config('app.cash_payment_review','off',true);
 RETURN QUERY SELECT c.id,t.id,t.status::text,t.platform_minor,t.user_minor;
END
$function$;
