import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { cookie,json,method,sameOrigin } from "../lib/server/http.js";
import { hasActiveAuthSession } from "../lib/server/sessions.js";
import { consumeRateLimit,clientIp } from "../lib/server/rate-limit.js";

// Fail-closed until an Afghan-origin, Turkey-card provider is contractually approved and its signed webhook is live.
const statuses={pending:"در انتظار بررسی",under_review:"در حال بررسی",approved:"تأیید اداری؛ پرداخت نشده",processing:"در حال پردازش توسط ارائه‌دهنده",paid:"پرداخت‌شده و تأییدشده",rejected:"ردشده",failed:"ناموفق",cancelled:"لغوشده"};

export default async function handler(req,res){
 if(!method(req,res,["GET","POST"]))return;
 const secret=process.env.AUTH_SECRET||"",db=process.env.DATABASE_URL||process.env.POSTGRES_URL,token=cookie(req,"afghan_user");
 if(secret.length<32||!db||!token)return json(res,401,{error:"ابتدا وارد حساب کاربری شوید."});
 const sql=neon(db);let payload;
 try{
  ({payload}=await jwtVerify(token,new TextEncoder().encode(secret),{issuer:"afghan-store",audience:"afghan-store-user"}));
  if(payload.role!=="user"||!await hasActiveAuthSession(sql,payload,"user"))return json(res,401,{error:"نشست کاربری معتبر نیست."});
 }catch{return json(res,401,{error:"نشست کاربری معتبر نیست."});}
 if(req.method==="POST"&&!sameOrigin(req))return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
 let rate;try{rate=await consumeRateLimit(sql,"payout-requests-user",String(payload.sub||clientIp(req)),req.method==="GET"?30:3,60);}catch{return json(res,503,{error:"کنترل امنیتی در دسترس نیست."});}
 if(!rate.allowed)return json(res,429,{error:"درخواست‌های برداشت بیش از حد مجاز است."});
 try{
  if(req.method==="GET"){
   const rows=await sql`SELECT id,amount_minor,currency,destination_type,destination_hint,status,fee_minor,net_amount_minor,payout_currency,payout_amount_minor,exchange_rate,provider_reference,receipt_reference,receipt_url,created_at,updated_at,paid_at
    FROM payout_requests WHERE user_id=${payload.sub} ORDER BY created_at DESC LIMIT 50`;
   return json(res,200,{requests:rows.map(x=>({...x,status_label:statuses[x.status]||"نامشخص",destination_label:"کارت بانکی ترکیه •••• "+x.destination_hint})),method_type:"turkish_bank_card",real_payouts_enabled:false});
  }
  const body=req.body||{};
  if(["card_number","pan","cvv","cvc","pin","card_password","security_code"].some(k=>Object.prototype.hasOwnProperty.call(body,k)))
   return json(res,400,{error:"اطلاعات کامل کارت را در درخواست برداشت ارسال نکنید."});
  const [settings,providers]=await Promise.all([
   sql`SELECT payouts_enabled,turkish_card_payouts_enabled,withdrawable_enabled,bank_account_configured FROM monetization_runtime_settings WHERE id=1`,
   sql`SELECT provider_key FROM payout_provider_connections WHERE enabled=true AND provider_state='configured' AND source_country='AF' AND destination_country='TR' AND payout_method='card' AND destination_market_verified=true AND origin_market_verified=true AND merchant_kyb_approved=true AND card_tokenization_verified=true AND ownership_verification_verified=true AND webhook_signature_verified=true LIMIT 1`
  ]);
  const s=settings[0]||{};
  if(!(s.payouts_enabled&&s.turkish_card_payouts_enabled&&s.withdrawable_enabled&&s.bank_account_configured&&providers.length))
   return json(res,423,{error:"درخواست برداشت به کارت ترکیه فعلاً غیرفعال است؛ اتصال و تأیید ارائه‌دهنده هنوز کامل نشده است."});
  return json(res,503,{error:"موتور برداشت ارائه‌دهنده هنوز پیاده‌سازی و آزمایش نشده است؛ هیچ درخواست یا پرداختی ثبت نشد."});
 }catch{return json(res,500,{error:"دریافت وضعیت برداشت ناموفق بود."});}
}
