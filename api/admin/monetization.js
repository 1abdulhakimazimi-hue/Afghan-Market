import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../../lib/server/http.js";
import { requireAdmin } from "../../lib/server/admin.js";
import { enforceAdminRateLimit } from "../../lib/server/admin-rate-limit.js";

const SOURCES = new Set(["ads_banner","ads_video","app_sale_commission","featured_listing","subscription","business_promotion","paid_service","affiliate"]);
const CURRENCIES = new Set(["AFN","USD","EUR"]);
const safeInt = (v,min=0,max=1000000000000) => Number.isSafeInteger(Number(v)) && Number(v)>=min && Number(v)<=max;

export default async function handler(req,res) {
  if (!method(req,res,["GET","POST","PATCH"])) return;
  const admin = await requireAdmin(req);
  if (!admin) return json(res,401,{error:"ابتدا وارد حساب مدیر شوید."});
  const db = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!db) return json(res,503,{error:"پایگاه‌داده وصل نیست."});
  const sql = neon(db);
  if (req.method !== "GET" && !sameOrigin(req)) return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
  if (req.method === "PATCH") return json(res,423,{error:"بررسی و پرداخت درخواست‌های برداشت تا اتصال حساب بانکی غیرفعال است."});
  let rate;
  try { rate = await enforceAdminRateLimit(sql,req,admin,"monetization",req.method==="GET"?60:20,60); }
  catch { return json(res,503,{error:"سامانهٔ محدودیت درخواست مدیر در دسترس نیست."}); }
  if (!rate.allowed) return json(res,429,{error:"تعداد درخواست‌های مدیریتی بیش از حد مجاز است.",retry_after:rate.retryAfterSeconds});

  if (req.method === "GET") {
    try {
      const [sources,plans,totals,daily,weekly,monthly,sourceTotals,transactions,payouts,campaigns,cashRequests] = await Promise.all([
        sql`SELECT source_key,enabled,platform_bps,user_bps,updated_at FROM monetization_source_settings ORDER BY source_key`,
        sql`SELECT id,slug,kind,name,description,price_minor,currency,duration_days,active,config FROM monetization_plans ORDER BY kind,name`,
        sql`SELECT currency,COALESCE(sum(platform_minor) FILTER (WHERE status='confirmed'),0)::bigint AS platform_total,COALESCE(sum(gross_minor) FILTER (WHERE status='confirmed'),0)::bigint AS gross_total,COALESCE(sum(user_minor) FILTER (WHERE status='confirmed'),0)::bigint AS user_total,COALESCE(sum(gross_minor) FILTER (WHERE status='pending'),0)::bigint AS pending_total FROM monetization_transactions WHERE metadata->>'test_only' IS DISTINCT FROM 'true' GROUP BY currency ORDER BY currency`,
        sql`SELECT currency,COALESCE(sum(platform_minor),0)::bigint AS total FROM monetization_transactions WHERE status='confirmed' AND metadata->>'test_only' IS DISTINCT FROM 'true' AND verified_at>=date_trunc('day',now()) GROUP BY currency`,
        sql`SELECT currency,COALESCE(sum(platform_minor),0)::bigint AS total FROM monetization_transactions WHERE status='confirmed' AND metadata->>'test_only' IS DISTINCT FROM 'true' AND verified_at>=date_trunc('week',now()) GROUP BY currency`,
        sql`SELECT currency,COALESCE(sum(platform_minor),0)::bigint AS total FROM monetization_transactions WHERE status='confirmed' AND metadata->>'test_only' IS DISTINCT FROM 'true' AND verified_at>=date_trunc('month',now()) GROUP BY currency`,
        sql`SELECT source_key,currency,COALESCE(sum(platform_minor) FILTER (WHERE status='confirmed'),0)::bigint AS platform_total,COALESCE(sum(gross_minor) FILTER (WHERE status='confirmed'),0)::bigint AS gross_total,COALESCE(sum(user_minor) FILTER (WHERE status='confirmed'),0)::bigint AS user_total,COALESCE(sum(gross_minor) FILTER (WHERE status='pending'),0)::bigint AS pending_total FROM monetization_transactions WHERE metadata->>'test_only' IS DISTINCT FROM 'true' GROUP BY source_key,currency ORDER BY source_key,currency`,
        sql`SELECT id,idempotency_key,source_key,status,gross_minor,platform_minor,user_minor,currency,user_id,external_reference,evidence_ref,description,created_at,verified_at FROM monetization_transactions WHERE metadata->>'test_only' IS DISTINCT FROM 'true' ORDER BY created_at DESC LIMIT ${req.query?.export === '1' ? 5000 : 100}`,
        sql`SELECT p.id,p.user_id,u.display_name,u.email,p.amount_minor,p.currency,p.destination_type,p.destination_hint,p.status,p.fee_minor,p.net_amount_minor,p.payout_currency,p.payout_amount_minor,p.provider_key,p.provider_reference,p.receipt_reference,p.receipt_url,p.paid_at,p.admin_note,p.created_at,p.updated_at FROM payout_requests p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 100`,
        sql`SELECT id,title,format,budget_minor,currency,status,payment_transaction_id,starts_at,ends_at,created_at FROM ad_campaigns ORDER BY created_at DESC LIMIT 100`,
        sql`SELECT c.id,c.buyer_user_id,u.display_name,u.email,c.source_key,c.order_reference,c.order_description,c.amount_minor,c.currency,c.status,c.evidence_mime,c.evidence_sha256,c.evidence_uploaded_at,c.manager_received_confirmed,c.manager_confirmed_by,c.manager_confirmed_at,c.rejection_reason,c.created_at,c.transaction_id,t.platform_minor,t.user_minor,t.external_reference FROM cash_payment_requests c JOIN users u ON u.id=c.buyer_user_id JOIN monetization_transactions t ON t.id=c.transaction_id ORDER BY c.created_at DESC LIMIT 100`
      ]);
      const [estimates,providers,platformWallets,userWallets,controls,payoutProviders] = await Promise.all([
        sql`SELECT id,source_key,user_id,amount_minor,currency,estimate_status,external_reference,evidence_ref,period_start,period_end,recorded_by,created_at FROM monetization_estimates ORDER BY created_at DESC LIMIT 100`,
        sql`SELECT provider_key,provider_state,enabled,last_verified_at,updated_at FROM monetization_provider_connections ORDER BY provider_key`,
        sql`SELECT currency,COALESCE(sum(CASE WHEN entry_type='credit' THEN amount_minor ELSE -amount_minor END),0)::bigint AS balance_minor,count(*)::int AS ledger_entries FROM wallet_ledger WHERE wallet_type='platform' GROUP BY currency`,
        sql`SELECT currency,count(DISTINCT user_id)::int AS wallet_count,COALESCE(sum(CASE WHEN entry_type='credit' THEN amount_minor ELSE -amount_minor END),0)::bigint AS confirmed_total_minor FROM wallet_ledger WHERE wallet_type='user' GROUP BY currency`,
        sql`SELECT payouts_enabled,transfers_enabled,withdrawable_enabled,bank_account_configured,turkish_card_payouts_enabled FROM monetization_runtime_settings WHERE id=1`,
        sql`SELECT provider_key,provider_state,source_country,destination_country,payout_method,destination_market_verified,origin_market_verified,merchant_kyb_approved,card_tokenization_verified,ownership_verification_verified,webhook_signature_verified,enabled,last_verified_at FROM payout_provider_connections ORDER BY provider_key`
      ]);
      return json(res,200,{sources,plans,totals,daily,weekly,monthly,sourceTotals,transactions,payouts,campaigns,cashRequests,estimates,providers,platformWallets,userWallets,controls:controls[0]||{payouts_enabled:false,transfers_enabled:false,withdrawable_enabled:false,bank_account_configured:false,turkish_card_payouts_enabled:false},payoutProviders,withdrawals_enabled:false,transfers_enabled:false,real_payments_enabled:false});
    } catch (e) {
      return json(res,500,{error:"خواندن گزارش مالی ناموفق بود. مهاجرت دفترکل را بررسی کنید.",detail:process.env.NODE_ENV==="development"?String(e.message):undefined});
    }
  }

  const body=req.body||{};
  try {
    if (req.method==="POST" && body.action==="estimate.create") {
      const source=String(body.source_key||""), amount=Number(body.amount_minor), status=String(body.estimate_status||"");
      const currency=String(body.currency||"AFN").toUpperCase(), evidence=String(body.evidence_ref||"").trim();
      const userId=body.user_id?String(body.user_id):null;
      if(!SOURCES.has(source)||!safeInt(amount)||!["estimated","unconfirmed"].includes(status)||!CURRENCIES.has(currency)||evidence.length<8||evidence.length>1000)
        return json(res,400,{error:"مبلغ، منبع، وضعیت یا سند تخمین معتبر نیست."});
      if(userId){const user=await sql`SELECT id FROM users WHERE id=${userId} AND status='active' LIMIT 1`;if(!user.length)return json(res,400,{error:'کاربر دریافت‌کننده معتبر نیست.'});}
      const rows=await sql`INSERT INTO monetization_estimates(source_key,user_id,amount_minor,currency,period_start,period_end,estimate_status,external_reference,evidence_ref,metadata,recorded_by)
        VALUES(${source},${userId},${amount},${currency},${body.period_start||null},${body.period_end||null},${status},${String(body.external_reference||"").slice(0,180)},${evidence},${JSON.stringify(body.metadata||{})}::jsonb,${admin.email})
        RETURNING id,source_key,user_id,amount_minor,currency,estimate_status,created_at`;
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'monetization_estimate_created','monetization_estimate',${rows[0].id},${JSON.stringify({source,amount_minor:amount,currency,status,user_id:userId})}::jsonb)`;
      return json(res,201,{ok:true,estimate:rows[0],wallet_credited:false,message:"تخمین ثبت شد و به موجودی کیف پول اضافه نشد."});
    }

    if (req.method==="POST" && body.action==="source.update") {
      const key=String(body.source_key||"");
      const platform=Number(body.platform_bps), user=Number(body.user_bps);
      if (!SOURCES.has(key)||!Number.isInteger(platform)||!Number.isInteger(user)||platform<0||user<0||platform>10000||user>10000||platform+user!==10000)
        return json(res,400,{error:"منبع یا درصد سهم‌ها معتبر نیست؛ مجموع دو سهم باید دقیقاً ۱۰۰٪ باشد."});
      if(body.enabled===true && ["ads_banner","ads_video"].includes(key)){
        const provider=await sql`SELECT provider_state,enabled FROM monetization_provider_connections WHERE provider_key='admob' LIMIT 1`;
        if(!provider.length||provider[0].provider_state!=="configured"||!provider[0].enabled)
          return json(res,423,{error:"درآمد شبکهٔ تبلیغاتی فقط پس از اتصال و تأیید AdMob فعال می‌شود."});
      }
      if(body.enabled===true && !["ads_banner","ads_video","app_sale_commission","featured_listing","subscription","business_promotion","paid_service","affiliate"].includes(key))
        return json(res,400,{error:"منبع درآمد ناشناخته است."});
      const rows=await sql`UPDATE monetization_source_settings SET enabled=${body.enabled===true},platform_bps=${platform},user_bps=${user},updated_at=now(),updated_by=${admin.email} WHERE source_key=${key} RETURNING source_key,enabled,platform_bps,user_bps`;
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'monetization_source_updated','revenue_source',${key},${JSON.stringify({enabled:body.enabled===true,platform_bps:platform,user_bps:user})}::jsonb)`;
      return json(res,200,{ok:true,source:rows[0]});
    }

    if (req.method==="POST" && body.action==="transaction.create") {
      const source=String(body.source_key||""), key=String(body.idempotency_key||""), currency=String(body.currency||"AFN").toUpperCase();
      const gross=Number(body.gross_minor), userId=body.user_id?String(body.user_id):null;
      const external=String(body.external_reference||"").trim(), evidence=String(body.evidence_ref||"").trim(), description=String(body.description||"").trim();
      if (!SOURCES.has(source)||!/^[-A-Za-z0-9_:/.]{8,180}$/.test(key)||!safeInt(gross,1)||!CURRENCIES.has(currency)||external.length<6||external.length>180||evidence.length<8||evidence.length>1000||description.length<3||description.length>500)
        return json(res,400,{error:"اطلاعات ثبت درآمد کامل یا معتبر نیست. درآمد بدون مرجع پرداخت و مدرک قابل بررسی ثبت نمی‌شود."});
      const settings=await sql`SELECT enabled,user_bps FROM monetization_source_settings WHERE source_key=${source} LIMIT 1`;
      if (!settings.length||!settings[0].enabled) return json(res,409,{error:"این منبع درآمد هنوز در تنظیمات فعال نشده است."});
      const userBps=Number(settings[0].user_bps||0);
      if (userBps>0 && !userId) return json(res,400,{error:"برای این منبع، شناسهٔ کاربر دریافت‌کنندهٔ سهم الزامی است."});
      if (userId) {
        const exists=await sql`SELECT id FROM users WHERE id=${userId} AND status='active' LIMIT 1`;
        if (!exists.length) return json(res,400,{error:"کاربر دریافت‌کننده معتبر نیست."});
      }
      const userShare=Math.floor(gross*userBps/10000);
      const platformShare=gross-userShare;
      const inserted=await sql`INSERT INTO monetization_transactions(idempotency_key,source_key,status,gross_minor,platform_minor,user_minor,currency,user_id,external_reference,evidence_ref,description,created_by)
        VALUES(${key},${source},'pending',${gross},${platformShare},${userShare},${currency},${userId},${external},${evidence},${description},${admin.email})
        ON CONFLICT(idempotency_key) DO NOTHING RETURNING id,status,gross_minor,platform_minor,user_minor`;
      if (!inserted.length) {
        const existing=await sql`SELECT id,status,source_key,gross_minor,platform_minor,user_minor,currency,user_id,external_reference FROM monetization_transactions WHERE idempotency_key=${key} LIMIT 1`;
        const prior=existing[0];
        if(!prior||prior.source_key!==source||Number(prior.gross_minor)!==gross||prior.currency!==currency||prior.user_id!==userId||prior.external_reference!==external) return json(res,409,{error:"کلید تکرار برای اطلاعات متفاوت استفاده شده است؛ تراکنش جدید ثبت نشد."});
        return json(res,200,{ok:true,idempotent:true,transaction:prior});
      }
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'monetization_transaction_created','monetization_transaction',${inserted[0].id},${JSON.stringify({source,gross_minor:gross,currency,external_reference:external})}::jsonb)`;
      return json(res,201,{ok:true,transaction:inserted[0],message:"تراکنش در انتظار تأیید مدیر ثبت شد؛ هنوز درآمد قابل برداشت نیست."});
    }

    if (req.method==="POST" && body.action==="cash.verify") {
      const id=String(body.id||"");
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)||body.cash_received_confirmed!==true)
        return json(res,400,{error:"برای تأیید باید شناسه معتبر و تأیید صریح دریافت فیزیکی پول ارائه شود."});
      const rows=await sql`SELECT * FROM confirm_cash_payment(${id}::uuid,${admin.email},true)`;
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata)
        VALUES(${admin.email},'cash_payment_physically_received_and_confirmed','cash_payment_request',${id},${JSON.stringify({transaction_id:rows[0].transaction_id,platform_minor:rows[0].platform_minor,user_minor:rows[0].user_minor})}::jsonb)`;
      return json(res,200,{ok:true,cash_payment:rows[0],message:"دریافت نقدی توسط مدیر تأیید شد؛ سهم‌ها فقط یک‌بار در دفترکل ثبت شدند."});
    }

    if (req.method==="POST" && body.action==="cash.reject") {
      const id=String(body.id||""),reason=String(body.reason||"").trim().slice(0,500);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)||reason.length<3)
        return json(res,400,{error:"شناسه درخواست و دلیل رد الزامی است."});
      const rows=await sql`SELECT * FROM reject_cash_payment(${id}::uuid,${admin.email},${reason})`;
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata)
        VALUES(${admin.email},'cash_payment_rejected','cash_payment_request',${id},${JSON.stringify({reason})}::jsonb)`;
      return json(res,200,{ok:true,cash_payment:rows[0],message:"درخواست پرداخت نقدی رد شد؛ هیچ موجودی به کیف پول اضافه نشد."});
    }

    if (req.method==="POST" && body.action==="transaction.verify") {
      const id=String(body.id||"");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
        return json(res,400,{error:"شناسهٔ تراکنش معتبر نیست."});
      const rows=await sql`SELECT * FROM confirm_monetization_transaction(${id}::uuid,${admin.email})`;
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'monetization_transaction_verified','monetization_transaction',${id},${JSON.stringify({source:"admin_manual_review"})}::jsonb)`;
      return json(res,200,{ok:true,transaction:rows[0],message:"تراکنش تأیید شد و سهم‌ها در دفترکل ثبت شدند."});
    }

    if (req.method==="POST" && body.action==="transaction.reject") {
      const id=String(body.id||""), note=String(body.note||"").trim().slice(0,500);
      if (!note||!/^[0-9a-f-]{36}$/i.test(id)) return json(res,400,{error:"شناسه و دلیل رد الزامی است."});
      const rows=await sql`UPDATE monetization_transactions SET status='rejected' WHERE id=${id} AND status='pending' RETURNING id,status`;
      if (!rows.length) return json(res,409,{error:"تراکنش در انتظار بررسی پیدا نشد."});
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'monetization_transaction_rejected','monetization_transaction',${id},${JSON.stringify({note})}::jsonb)`;
      return json(res,200,{ok:true,transaction:rows[0]});
    }

    if (req.method==="POST" && body.action==="plan.save") {
      const slug=String(body.slug||"").trim().toLowerCase(),kind=String(body.kind||""),name=String(body.name||"").trim(),description=String(body.description||"").trim().slice(0,1000);
      const price=Number(body.price_minor),currency=String(body.currency||"AFN").toUpperCase(),days=body.duration_days===""||body.duration_days==null?null:Number(body.duration_days);
      if (!/^[a-z0-9-]{2,80}$/.test(slug)||!["subscription","featured_listing","paid_service","advertising"].includes(kind)||name.length<2||name.length>140||!safeInt(price)||!CURRENCIES.has(currency)||(days!==null&&(!Number.isInteger(days)||days<1||days>3650)))
        return json(res,400,{error:"مشخصات محصول یا قیمت معتبر نیست."});
      const rows=await sql`INSERT INTO monetization_plans(slug,kind,name,description,price_minor,currency,duration_days,active,updated_at)
        VALUES(${slug},${kind},${name},${description},${price},${currency},${days},${body.active===true},now())
        ON CONFLICT(slug) DO UPDATE SET kind=EXCLUDED.kind,name=EXCLUDED.name,description=EXCLUDED.description,price_minor=EXCLUDED.price_minor,currency=EXCLUDED.currency,duration_days=EXCLUDED.duration_days,active=EXCLUDED.active,updated_at=now()
        RETURNING id,slug,kind,name,price_minor,currency,duration_days,active`;
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'monetization_plan_saved','monetization_plan',${rows[0].id},${JSON.stringify({slug,kind,price_minor:price,currency})}::jsonb)`;
      return json(res,200,{ok:true,plan:rows[0]});
    }

    if (req.method==="POST" && body.action==="campaign.create") {
      const title=String(body.title||"").trim(),format=String(body.format||""),url=String(body.target_url||"").trim(),creative=String(body.creative_url||"").trim(),budget=Number(body.budget_minor),currency=String(body.currency||"AFN").toUpperCase();
      if (title.length<3||title.length>140||!["banner","video","business"].includes(format)||!/^https:\/\//i.test(url)||(creative&&!/^https:\/\//i.test(creative))||(["banner","video"].includes(format)&&!creative)||!safeInt(budget,1)||!CURRENCIES.has(currency))
        return json(res,400,{error:"مشخصات کمپین تبلیغاتی معتبر نیست."});
      const rows=await sql`INSERT INTO ad_campaigns(title,format,body,creative_url,target_url,budget_minor,currency,status) VALUES(${title},${format},${String(body.body||"").slice(0,500)},${creative||null},${url},${budget},${currency},'pending_payment') RETURNING id,title,format,budget_minor,currency,status`;
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'ad_campaign_created','ad_campaign',${rows[0].id},${JSON.stringify({format,budget_minor:budget,currency})}::jsonb)`;
      return json(res,201,{ok:true,campaign:rows[0],message:"کمپین ثبت شد؛ تا تأیید پرداخت و بررسی مدیر نمایش داده نمی‌شود."});
    }

    if (req.method==="PATCH" && body.action==="payout.review") {
      const id=String(body.id||""),status=String(body.status||""),note=String(body.note||"").trim().slice(0,500);
      if (!/^[0-9a-f-]{36}$/i.test(id)||!["approved","rejected"].includes(status)) return json(res,400,{error:"تصمیم درخواست برداشت معتبر نیست."});
      const rows=await sql`UPDATE payout_requests SET status=${status},admin_note=${note||null},reviewed_by=${admin.email},reviewed_at=now() WHERE id=${id} AND status='pending' RETURNING id,user_id,amount_minor,currency,status`;
      if (!rows.length) return json(res,409,{error:"درخواست برداشت در انتظار بررسی پیدا نشد."});
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'payout_request_reviewed','payout_request',${id},${JSON.stringify({status,note})}::jsonb)`;
      return json(res,200,{ok:true,payout:rows[0],message:status==="approved"?"درخواست تأیید اداری شد؛ پرداخت واقعی انجام نشده است.":"درخواست رد شد."});
    }
    if (req.method==="POST" && body.action==="campaign.activate") {
      const id=String(body.id||""),transactionId=String(body.transaction_id||"");
      if(!/^[0-9a-f-]{36}$/i.test(id)||!/^[0-9a-f-]{36}$/i.test(transactionId)) return json(res,400,{error:"شناسه کمپین یا تراکنش معتبر نیست."});
      const verified=await sql`SELECT id,source_key,gross_minor FROM monetization_transactions WHERE id=${transactionId} AND status='confirmed' AND source_key IN ('ads_banner','ads_video','business_promotion') LIMIT 1`;
      if(!verified.length) return json(res,409,{error:"پرداخت کمپین هنوز تأیید نشده است."});
      const rows=await sql`UPDATE ad_campaigns SET payment_transaction_id=${transactionId},status='active',starts_at=COALESCE(starts_at,now()) WHERE id=${id} AND status IN ('pending_payment','pending_review') AND budget_minor<=${verified[0].gross_minor} AND ( ${verified[0].source_key}='business_promotion' OR format=CASE WHEN ${verified[0].source_key}='ads_banner' THEN 'banner' WHEN ${verified[0].source_key}='ads_video' THEN 'video' ELSE 'business' END ) RETURNING id,title,status`;
      if(!rows.length) return json(res,409,{error:"مبلغ یا نوع پرداخت با کمپین سازگار نیست یا کمپین قبلاً فعال شده است."});
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'ad_campaign_activated','ad_campaign',${id},${JSON.stringify({transaction_id:transactionId})}::jsonb)`;
      return json(res,200,{ok:true,campaign:rows[0]});
    }

    if (req.method==="POST" && body.action==="benefit.activate") {
      const kind=String(body.kind||""),userId=String(body.user_id||""),planId=String(body.plan_id||""),transactionId=String(body.transaction_id||""),targetId=String(body.target_id||"");
      if(!["subscription","featured_listing","paid_service"].includes(kind)||!/^[0-9a-f-]{36}$/i.test(userId)||!/^[0-9a-f-]{36}$/i.test(planId)||!/^[0-9a-f-]{36}$/i.test(transactionId)) return json(res,400,{error:"مشخصات فعال‌سازی محصول معتبر نیست."});
      const [plan,tx]=await Promise.all([
        sql`SELECT * FROM monetization_plans WHERE id=${planId} AND active=true AND kind=${kind} LIMIT 1`,
        sql`SELECT id,source_key,gross_minor,user_id FROM monetization_transactions WHERE id=${transactionId} AND status='confirmed' LIMIT 1`
      ]);
      const expectedSource=kind==="subscription"?"subscription":kind==="featured_listing"?"featured_listing":"paid_service";
      if(!plan.length||!tx.length||tx[0].source_key!==expectedSource||Number(tx[0].gross_minor)<Number(plan[0].price_minor)) return json(res,409,{error:"محصول فعال یا پرداخت تأییدشده با منبع و مبلغ کافی پیدا نشد."});
      if(kind==="subscription"){
        const rows=await sql`INSERT INTO user_subscriptions(user_id,plan_id,payment_transaction_id,starts_at,ends_at) VALUES(${userId},${planId},${transactionId},now(),now()+make_interval(days=>${Number(plan[0].duration_days||30)})) RETURNING id,user_id,ends_at,status`;
        await sql`UPDATE users SET account_tier='gold',gold_since=COALESCE(gold_since,now()) WHERE id=${userId}`;
        await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'monetization_subscription_activated','user_subscription',${rows[0].id},${JSON.stringify({user_id:userId,plan_id:planId,transaction_id:transactionId})}::jsonb)`;
        return json(res,201,{ok:true,benefit:rows[0]});
      }
      if(kind==="featured_listing"){
        if(!/^[0-9a-f-]{36}$/i.test(targetId)) return json(res,400,{error:"شناسه برنامه لازم است."});
        const app=await sql`SELECT id FROM apps WHERE id=${targetId} AND status='published' LIMIT 1`;
        if(!app.length) return json(res,404,{error:"فقط برنامهٔ منتشرشده می‌تواند معرفی ویژه بگیرد."});
        const rows=await sql`INSERT INTO featured_listings(app_id,plan_id,payment_transaction_id,starts_at,ends_at) VALUES(${targetId},${planId},${transactionId},now(),now()+make_interval(days=>${Number(plan[0].duration_days||7)})) RETURNING id,app_id,ends_at,status`;
        await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'monetization_featured_listing_activated','featured_listing',${rows[0].id},${JSON.stringify({app_id:targetId,plan_id:planId,transaction_id:transactionId})}::jsonb)`;
        return json(res,201,{ok:true,benefit:rows[0]});
      }
      const rows=await sql`INSERT INTO paid_service_orders(user_id,plan_id,payment_transaction_id,status,service_note) VALUES(${userId},${planId},${transactionId},'paid',${String(body.note||"").slice(0,1000)}) RETURNING id,user_id,status`;
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'monetization_paid_service_order_created','paid_service_order',${rows[0].id},${JSON.stringify({user_id:userId,plan_id:planId,transaction_id:transactionId})}::jsonb)`;
      return json(res,201,{ok:true,benefit:rows[0]});
    }

    if (req.method==="POST" && body.action==="referrals.convert") {
      const transactionId=String(body.transaction_id||""),referredUserId=String(body.referred_user_id||"");
      if(!/^[0-9a-f-]{36}$/i.test(transactionId)||!/^[0-9a-f-]{36}$/i.test(referredUserId)) return json(res,400,{error:"شناسه تراکنش یا کاربر معرفی‌شده معتبر نیست."});
      const tx=await sql`SELECT id,user_id,source_key,status FROM monetization_transactions WHERE id=${transactionId} AND source_key='affiliate' AND status='confirmed' LIMIT 1`;
      if(!tx.length||!tx[0].user_id) return json(res,409,{error:"تراکنش همکاری در فروش تأییدشده با دریافت‌کننده مشخص پیدا نشد."});
      const rows=await sql`UPDATE affiliate_referrals SET status='converted',conversion_transaction_id=${transactionId},converted_at=now() WHERE referrer_user_id=${tx[0].user_id} AND referred_user_id=${referredUserId} AND status='pending' RETURNING id,status`;
      if(!rows.length) return json(res,409,{error:"ارجاع معتبری برای این تراکنش پیدا نشد یا قبلاً تبدیل شده است."});
      await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${admin.email},'affiliate_referral_converted','affiliate_referral',${rows[0].id},${JSON.stringify({transaction_id:transactionId})}::jsonb)`;
      return json(res,200,{ok:true,referral:rows[0]});
    }

    return json(res,400,{error:"عملیات مالی ناشناخته است."});
  } catch(e) {
    const message=String(e?.message||"");
    if (message.includes("duplicate key")||message.includes("unique constraint")) return json(res,409,{error:"شناسهٔ مرجع یا کلید تکراری است؛ درآمد دوباره ثبت نشد."});
    if (message.includes("transaction_not_found")||message.includes("transaction_not_pending")) return json(res,409,{error:"تراکنش پیدا نشد یا قبلاً تعیین تکلیف شده است."});
    return json(res,500,{error:"عملیات مالی انجام نشد؛ هیچ پرداخت واقعی اجرا نشده است.",detail:process.env.NODE_ENV==="development"?message:undefined});
  }
}
