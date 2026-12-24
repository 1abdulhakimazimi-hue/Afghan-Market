import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { cookie,json,method,sameOrigin } from "../lib/server/http.js";
import { hasActiveAuthSession } from "../lib/server/sessions.js";
import { consumeRateLimit,clientIp } from "../lib/server/rate-limit.js";

export default async function handler(req,res){
 if(!method(req,res,["GET","POST","DELETE"]))return;
 const secret=process.env.AUTH_SECRET||"",db=process.env.DATABASE_URL||process.env.POSTGRES_URL,token=cookie(req,"afghan_user");
 if(secret.length<32||!db||!token)return json(res,401,{error:"ابتدا وارد حساب کاربری شوید."});
 const sql=neon(db);let payload;
 try{
  ({payload}=await jwtVerify(token,new TextEncoder().encode(secret),{issuer:"afghan-store",audience:"afghan-store-user"}));
  if(payload.role!=="user"||!await hasActiveAuthSession(sql,payload,"user"))return json(res,401,{error:"نشست کاربری معتبر نیست."});
 }catch{return json(res,401,{error:"نشست کاربری معتبر نیست."});}
 if(req.method!=="GET"&&!sameOrigin(req))return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
 let rate;try{rate=await consumeRateLimit(sql,"payout-methods-user",String(payload.sub||clientIp(req)),req.method==="GET"?30:5,60);}catch{return json(res,503,{error:"کنترل امنیتی در دسترس نیست."});}
 if(!rate.allowed)return json(res,429,{error:"درخواست‌های روش برداشت بیش از حد مجاز است."});
 try{
  if(req.method==="GET"){
   const [methods,providers,settings]=await Promise.all([
    sql`SELECT id,method_type,country_code,card_brand,card_last4,ownership_status,eligibility_status,method_status,verified_at,created_at
      FROM payout_methods WHERE user_id=${payload.sub} AND method_status<>'revoked' ORDER BY created_at DESC`,
    sql`SELECT provider_key,provider_state,enabled,destination_market_verified,origin_market_verified,merchant_kyb_approved,card_tokenization_verified,ownership_verification_verified,webhook_signature_verified
      FROM payout_provider_connections ORDER BY provider_key`,
    sql`SELECT payouts_enabled,turkish_card_payouts_enabled,withdrawable_enabled,bank_account_configured FROM monetization_runtime_settings WHERE id=1`
   ]);
   const active=providers.find(p=>p.enabled&&p.provider_state==="configured"&&p.destination_market_verified&&p.origin_market_verified&&p.merchant_kyb_approved&&p.card_tokenization_verified&&p.ownership_verification_verified&&p.webhook_signature_verified);
   const s=settings[0]||{};
   const enabled=Boolean(active&&s.payouts_enabled&&s.turkish_card_payouts_enabled&&s.withdrawable_enabled&&s.bank_account_configured);
   return json(res,200,{methods,method_options:[{method_type:"turkish_bank_card",country_code:"TR",label:"کارت بانکی ترکیه",enabled,provider_ready:Boolean(active),reason:enabled?null:"ارائه‌دهندهٔ پرداخت با مبدأ افغانستان، مقصد ترکیه و تأیید مالکیت کارت هنوز تأیید و متصل نشده است."}],card_entry_mode:"provider_hosted_tokenization_only",raw_card_storage:false});
  }
  if(req.method==="POST"){
   const body=req.body||{};
   if(["card_number","pan","cvv","cvc","pin","card_password","security_code"].some(k=>Object.prototype.hasOwnProperty.call(body,k)))
    return json(res,400,{error:"ارسال شماره کامل کارت، CVV، رمز یا کد امنیتی به افغان مارکت مجاز نیست. ورود کارت فقط باید در فرم میزبانی‌شدهٔ ارائه‌دهنده انجام شود."});
   const providers=await sql`SELECT provider_key FROM payout_provider_connections WHERE enabled=true AND provider_state='configured'
    AND source_country='AF' AND destination_country='TR' AND payout_method='card'
    AND destination_market_verified=true AND origin_market_verified=true AND merchant_kyb_approved=true
    AND card_tokenization_verified=true AND ownership_verification_verified=true AND webhook_signature_verified=true LIMIT 1`;
   if(!providers.length)return json(res,423,{error:"ذخیرهٔ کارت فعلاً غیرفعال است؛ ارائه‌دهنده‌ای که مبدأ افغانستان، کارت ترکیه، توکن‌سازی و مالکیت کارت را تأیید کند هنوز فعال نیست."});
   return json(res,503,{error:"اتصال امن توکن‌سازی ارائه‌دهنده هنوز پیاده‌سازی نشده است؛ هیچ اطلاعات کارتی ذخیره نشد."});
  }
  const id=String(req.body?.id||"");
  if(!/^[0-9a-f-]{36}$/i.test(id))return json(res,400,{error:"شناسهٔ روش برداشت معتبر نیست."});
  const rows=await sql`UPDATE payout_methods SET method_status='revoked',updated_at=now() WHERE id=${id} AND user_id=${payload.sub} AND method_status<>'revoked' RETURNING id,method_status`;
  if(!rows.length)return json(res,404,{error:"روش برداشت پیدا نشد."});
  return json(res,200,{ok:true,method:rows[0],message:"روش برداشت غیرفعال شد."});
 }catch{return json(res,500,{error:"مدیریت روش برداشت ناموفق بود."});}
}
