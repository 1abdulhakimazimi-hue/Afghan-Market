import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { randomUUID, createHash } from "node:crypto";
import { cookie, json, method, sameOrigin } from "../lib/server/http.js";
import { hasActiveAuthSession } from "../lib/server/sessions.js";
import { consumeRateLimit, clientIp } from "../lib/server/rate-limit.js";

const SOURCES=new Set(["app_sale_commission","featured_listing","subscription","business_promotion","paid_service","affiliate"]);
const CURRENCIES=new Set(["AFN"]);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validEvidence(bytes,mime){
 if(bytes.length<8||bytes.length>2*1024*1024)return false;
 if(mime==="image/jpeg")return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
 if(mime==="image/png")return bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(mime==="image/webp")return bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP";
 if(mime==="application/pdf")return bytes.toString("ascii",0,5)==="%PDF-";
 return false;
}
export default async function handler(req,res){
 if(!method(req,res,["GET","POST"]))return;
 const secret=process.env.AUTH_SECRET||"",db=process.env.DATABASE_URL||process.env.POSTGRES_URL,token=cookie(req,"afghan_user");
 if(secret.length<32||!db||!token)return json(res,401,{error:"ابتدا وارد حساب کاربری شوید."});
 const sql=neon(db);let payload;
 try{
  ({payload}=await jwtVerify(token,new TextEncoder().encode(secret),{issuer:"afghan-store",audience:"afghan-store-user"}));
  if(payload.role!=="user"||!payload.sub||!await hasActiveAuthSession(sql,payload,"user"))return json(res,401,{error:"نشست کاربری معتبر نیست."});
 }catch{return json(res,401,{error:"نشست کاربری معتبر نیست."});}
 if(req.method==="POST"&&!sameOrigin(req))return json(res,403,{error:"مبدأ درخواست مجاز نیست."});
 let limit;try{limit=await consumeRateLimit(sql,"cash-payment-user",String(payload.sub||clientIp(req)),12,60);}catch{return json(res,503,{error:"سامانهٔ امنیتی پرداخت نقدی در دسترس نیست."});}
 if(!limit.allowed)return json(res,429,{error:"تعداد درخواست‌ها بیش از حد مجاز است.",retry_after:limit.retryAfterSeconds});
 try{
  if(req.method==="GET"){
   const rows=await sql`SELECT id,source_key,order_reference,order_description,amount_minor,currency,status,evidence_mime,evidence_sha256,created_at,updated_at,rejection_reason,manager_confirmed_at
    FROM cash_payment_requests WHERE buyer_user_id=${payload.sub} ORDER BY created_at DESC LIMIT 50`;
   return json(res,200,{requests:rows,method:"cash_in_person",message:"درخواست فقط پس از بررسی رسید و تأیید دریافت فیزیکی پول توسط مدیر قطعی می‌شود."});
  }
  const body=req.body||{};
  if(body.action==="create"){
   const source=String(body.source_key||""),amount=Number(body.amount_minor),currency=String(body.currency||"AFN").toUpperCase();
   const order=String(body.order_reference||"").trim(),description=String(body.order_description||"").trim().slice(0,500);
   const idempotency=String(body.idempotency_key||"");
   const beneficiary=body.beneficiary_user_id?String(body.beneficiary_user_id):null;
   if(!SOURCES.has(source)||!Number.isSafeInteger(amount)||amount<1||amount>1000000000000||!CURRENCIES.has(currency)||order.length<4||order.length>180||description.length<3||!UUID.test(idempotency)|| (beneficiary&&!UUID.test(beneficiary)))
    return json(res,400,{error:"منبع، مبلغ، ارز، سفارش یا شناسهٔ یکتا معتبر نیست."});
   const settings=await sql`SELECT enabled,user_bps FROM monetization_source_settings WHERE source_key=${source} LIMIT 1`;
   if(!settings.length||!settings[0].enabled)return json(res,423,{error:"این منبع درآمد در محیط فعلی فعال نیست."});
   const userBps=Number(settings[0].user_bps||0);
   if(userBps>0&&!beneficiary)return json(res,400,{error:"برای این نوع درآمد، شناسهٔ دریافت‌کنندهٔ سهم الزامی است."});
   if(beneficiary){const b=await sql`SELECT id FROM users WHERE id=${beneficiary} AND status='active' LIMIT 1`;if(!b.length)return json(res,400,{error:"دریافت‌کنندهٔ سهم معتبر نیست."});}
   if(source==="affiliate"){
    const referral=await sql`SELECT id FROM affiliate_referrals WHERE referrer_user_id=${beneficiary} AND referred_user_id=${payload.sub} AND status='pending' LIMIT 1`;
    if(!referral.length)return json(res,409,{error:"ارجاع معتبر و در انتظار تبدیل برای این خرید پیدا نشد."});
   }
   const existing=await sql`SELECT c.id,c.source_key,c.amount_minor,c.currency,c.order_reference,c.status
    FROM cash_payment_requests c WHERE c.idempotency_key=${"cash:"+idempotency} LIMIT 1`;
   if(existing.length){
    const x=existing[0];if(x.source_key!==source||Number(x.amount_minor)!==amount||x.currency!==currency||x.order_reference!==order)return json(res,409,{error:"شناسهٔ یکتا قبلاً برای اطلاعات متفاوت استفاده شده است."});
    return json(res,200,{ok:true,idempotent:true,request:x});
   }
   const id=randomUUID(),transactionId=randomUUID(),external="CASH-"+id.toUpperCase();
   const userShare=Math.floor(amount*userBps/10000),platformShare=amount-userShare;
   const inserted=await sql`INSERT INTO monetization_transactions(id,idempotency_key,source_key,status,gross_minor,platform_minor,user_minor,currency,user_id,external_reference,evidence_ref,description,metadata,created_by)
    VALUES(${transactionId},${"cash:"+idempotency},${source},'pending',${amount},${platformShare},${userShare},${currency},${beneficiary},${external},${"cash-pending:"+id},${description},${JSON.stringify({payment_method:"cash_in_person",cash_request_id:id,buyer_user_id:payload.sub,order_reference:order})}::jsonb,${String(payload.email||"").toLowerCase()})
    RETURNING id,status,gross_minor,platform_minor,user_minor`;
   const rows=await sql`INSERT INTO cash_payment_requests(id,buyer_user_id,source_key,order_reference,order_description,amount_minor,currency,beneficiary_user_id,idempotency_key,transaction_id)
    VALUES(${id},${payload.sub},${source},${order},${description},${amount},${currency},${beneficiary},${"cash:"+idempotency},${inserted[0].id})
    RETURNING id,source_key,order_reference,amount_minor,currency,status,created_at`;
   await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata)
    VALUES(${String(payload.email||"").toLowerCase()},'cash_payment_requested','cash_payment_request',${id},${JSON.stringify({transaction_id:transactionId,source,amount_minor:amount,currency,order_reference:order})}::jsonb)`;
   return json(res,201,{ok:true,request:rows[0],transaction:inserted[0],message:"درخواست ثبت شد. پس از پرداخت حضوری، رسید را بارگذاری کنید؛ تا تأیید دریافت واقعی توسط مدیر، کیف پول شارژ نمی‌شود."});
  }
  if(body.action==="evidence.upload"){
   const id=String(body.id||""),mime=String(body.mime_type||""),filename=String(body.filename||"receipt").slice(0,180);
   const encoded=String(body.file_base64||"");
   if(!UUID.test(id)||!["image/jpeg","image/png","image/webp","application/pdf"].includes(mime)||!encoded||encoded.length>Math.ceil(2*1024*1024*4/3)+8)
    return json(res,400,{error:"فایل رسید یا شناسهٔ درخواست معتبر نیست. فقط JPG، PNG، WebP یا PDF تا ۲ مگابایت مجاز است."});
   const bytes=Buffer.from(encoded.replace(/^data:[^,]+,/, ""), "base64");
   if(!validEvidence(bytes,mime))return json(res,400,{error:"محتوای فایل با نوع اعلام‌شده سازگار نیست یا فایل معتبر نیست."});
   const sha=createHash("sha256").update(bytes).digest("hex");
   const result=await sql`SELECT * FROM attach_cash_payment_evidence(${id}::uuid,${payload.sub}::uuid,${bytes},${mime},${filename},${sha})`;
   await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata)
    VALUES(${String(payload.email||"").toLowerCase()},'cash_payment_evidence_uploaded','cash_payment_request',${id},${JSON.stringify({sha256:sha,mime,size:bytes.length})}::jsonb)`;
   return json(res,200,{ok:true,evidence:result[0],message:"رسید به‌صورت خصوصی ثبت شد. مدیر باید اصل دریافت پول را حضوری بررسی کند."});
  }
  return json(res,400,{error:"عملیات پرداخت نقدی ناشناخته است."});
 }catch(e){
  const m=String(e?.message||"");
  if(m.includes("cash_payment_order_once_idx")||m.includes("duplicate key"))return json(res,409,{error:"برای این سفارش قبلاً درخواست پرداخت فعال یا تأییدشده ثبت شده است."});
  if(m.includes("cash_request_not_found"))return json(res,404,{error:"درخواست پرداخت پیدا نشد."});
  return json(res,500,{error:"ثبت درخواست پرداخت نقدی انجام نشد.",detail:process.env.NODE_ENV==="development"?m:undefined});
 }
}
