import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { randomBytes } from "node:crypto";
import { cookie,json,method,sameOrigin } from "../lib/server/http.js";
import { hasActiveAuthSession } from "../lib/server/sessions.js";
import { consumeRateLimit } from "../lib/server/rate-limit.js";

export default async function handler(req,res){
 if(!method(req,res,["GET","POST"]))return;
 const secret=process.env.AUTH_SECRET||"",db=process.env.DATABASE_URL||process.env.POSTGRES_URL,token=cookie(req,"afghan_user");
 if(secret.length<32||!db||!token)return json(res,401,{error:"ابتدا وارد حساب کاربری شوید."});
 const sql=neon(db);let payload;
 try{({payload}=await jwtVerify(token,new TextEncoder().encode(secret),{issuer:"afghan-store",audience:"afghan-store-user"}));if(payload.role!=="user"||!await hasActiveAuthSession(sql,payload,"user"))return json(res,401,{error:"نشست کاربری معتبر نیست."});}catch{return json(res,401,{error:"نشست کاربری معتبر نیست."});}
 if(req.method==="POST"&&!sameOrigin(req))return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
 let rate;try{rate=await consumeRateLimit(sql,"affiliate-user",payload.sub,req.method==="GET"?30:5,60);}catch{return json(res,503,{error:"کنترل امنیتی در دسترس نیست."});}
 if(!rate.allowed)return json(res,429,{error:"درخواست‌های معرفی بیش از حد مجاز است."});
 if(req.method==="GET"){
  try{
   let rows=await sql`SELECT referral_code FROM affiliate_codes WHERE user_id=${payload.sub} LIMIT 1`;
   if(!rows.length){const code=randomBytes(12).toString("base64url");await sql`INSERT INTO affiliate_codes(user_id,referral_code) VALUES(${payload.sub},${code}) ON CONFLICT(user_id) DO NOTHING`;rows=await sql`SELECT referral_code FROM affiliate_codes WHERE user_id=${payload.sub} LIMIT 1`;}
   const stats=await sql`SELECT count(*)::int AS referrals,count(*) FILTER(WHERE status='converted')::int AS converted FROM affiliate_referrals WHERE referrer_user_id=${payload.sub}`;
   return json(res,200,{referral_code:rows[0].referral_code,...stats[0],reward_rule:"پاداش فقط پس از ثبت و تأیید درآمد واقعی محاسبه می‌شود."});
  }catch{return json(res,500,{error:"ساخت پیوند معرفی ناموفق بود."});}
 }
 const code=String(req.body?.referral_code||"").trim();
 if(!/^[A-Za-z0-9_-]{8,80}$/.test(code))return json(res,400,{error:"کد معرفی معتبر نیست."});
 try{
  const owner=await sql`SELECT user_id FROM affiliate_codes WHERE referral_code=${code} LIMIT 1`;
  if(!owner.length)return json(res,404,{error:"کد معرفی پیدا نشد."});
  if(owner[0].user_id===payload.sub)return json(res,400,{error:"نمی‌توانید کد معرفی خودتان را استفاده کنید."});
  const rows=await sql`INSERT INTO affiliate_referrals(referral_code,referrer_user_id,referred_user_id,status) VALUES(${code},${owner[0].user_id},${payload.sub},'pending') ON CONFLICT(referred_user_id) DO NOTHING RETURNING id,status`;
  if(!rows.length)return json(res,409,{error:"برای این حساب قبلاً کد معرفی ثبت شده است."});
  return json(res,201,{ok:true,referral:rows[0],message:"کد معرفی ثبت شد؛ پاداش پس از خرید معتبر و تأییدشده محاسبه می‌شود."});
 }catch{return json(res,500,{error:"ثبت کد معرفی ناموفق بود."});}
}
