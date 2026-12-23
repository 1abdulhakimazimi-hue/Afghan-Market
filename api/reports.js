import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../lib/server/http.js";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export default async function handler(req,res){
 if(!method(req,res,["POST"]))return;
 if(!sameOrigin(req))return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
 const databaseUrl=process.env.DATABASE_URL||process.env.POSTGRES_URL;
 if(!databaseUrl)return json(res,503,{error:"پایگاه‌داده در دسترس نیست."});
 const appId=String(req.body?.app_id||"").trim();
 const reason=String(req.body?.reason||"").trim().slice(0,1000);
 const email=String(req.body?.reporter_email||"").trim().toLowerCase().slice(0,254);
 if(!UUID.test(appId))return json(res,400,{error:"شناسه برنامه معتبر نیست."});
 if(reason.length<10)return json(res,400,{error:"لطفاً دلیل گزارش را دست‌کم در ۱۰ حرف توضیح دهید."});
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(res,400,{error:"ایمیل واردشده معتبر نیست."});
 try{
  const sql=neon(databaseUrl);
  try {
   const setting=await sql`SELECT settings->>'user_reports_enabled' AS enabled FROM store_settings WHERE id=1 LIMIT 1`;
   if(setting[0]?.enabled==='false')return json(res,403,{error:"ثبت گزارش در حال حاضر غیرفعال است."});
  } catch { /* use enabled-by-default until settings have been created */ }
  const app=await sql`SELECT id FROM apps WHERE id=${appId} AND status='published' LIMIT 1`;
  if(!app.length)return json(res,404,{error:"برنامه پیدا نشد."});
  const rows=await sql`INSERT INTO reports(app_id,reporter_email,reason) VALUES(${appId},${email||null},${reason}) RETURNING id,created_at`;
  return json(res,201,{ok:true,report:rows[0],message:"گزارش شما ثبت شد و برای بررسی به مدیر فرستاده شد."});
 }catch{return json(res,500,{error:"ثبت گزارش انجام نشد؛ دوباره تلاش کنید."});}
}
