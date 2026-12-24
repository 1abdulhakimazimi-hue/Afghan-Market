import { neon } from "@neondatabase/serverless";
import { createHash } from "node:crypto";
import { json,method,sameOrigin } from "../lib/server/http.js";
import { consumeRateLimit,clientIp } from "../lib/server/rate-limit.js";

export default async function handler(req,res){
 if(!method(req,res,["GET","POST"])) return;
 const db=process.env.DATABASE_URL||process.env.POSTGRES_URL;
 if(!db) return json(res,503,{error:"سرویس تبلیغات در دسترس نیست."});
 const sql=neon(db);
 const ip=clientIp(req);
 let limit;
 try{limit=await consumeRateLimit(sql,"public-ads",ip,req.method==="GET"?60:30,60);}catch{return json(res,503,{error:"کنترل امنیتی تبلیغات در دسترس نیست."});}
 if(!limit.allowed)return json(res,429,{error:"درخواست‌های تبلیغاتی بیش از حد مجاز است.",retry_after:limit.retryAfterSeconds});
 if(req.method==="GET"){
  try{
   const format=String(req.query?.format||"");
   if(format&&!["banner","video","business"].includes(format))return json(res,400,{error:"نوع جایگاه تبلیغاتی معتبر نیست."});
   const rows=await sql`SELECT c.id,c.title,c.format,c.body,c.creative_url,c.target_url,c.starts_at,c.ends_at
    FROM ad_campaigns c JOIN monetization_transactions t ON t.id=c.payment_transaction_id AND t.status='confirmed'
    WHERE c.status='active' AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
      AND (${format}='' OR c.format=${format})
    ORDER BY c.created_at DESC LIMIT 12`;
   return json(res,200,{ads:rows});
  }catch{return json(res,500,{error:"دریافت تبلیغات ناموفق بود."});}
 }
 if(!sameOrigin(req))return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
 const campaignId=String(req.body?.campaign_id||""),eventType=String(req.body?.event_type||""),eventKey=String(req.body?.event_key||"");
 if(!/^[0-9a-f-]{36}$/i.test(campaignId)||!["impression","click"].includes(eventType)||!/^[0-9a-f-]{36}$/i.test(eventKey))return json(res,400,{error:"رویداد تبلیغاتی معتبر نیست."});
 try{
  const valid=await sql`SELECT id FROM ad_campaigns c JOIN monetization_transactions t ON t.id=c.payment_transaction_id AND t.status='confirmed' WHERE c.id=${campaignId} AND c.status='active' LIMIT 1`;
  if(!valid.length)return json(res,404,{error:"تبلیغ فعال پیدا نشد."});
  const visitorHash=createHash("sha256").update("afghan-market-ad-event-v1:"+eventKey).digest("hex");
  const rows=await sql`INSERT INTO ad_events(campaign_id,event_type,event_key,visitor_hash) VALUES(${campaignId},${eventType},${eventKey},${visitorHash}) ON CONFLICT(campaign_id,event_type,event_key) DO NOTHING RETURNING id`;
  return json(res,202,{ok:true,recorded:rows.length===1});
 }catch{return json(res,500,{error:"ثبت رویداد تبلیغاتی ناموفق بود."});}
}
