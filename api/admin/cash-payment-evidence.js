import { neon } from "@neondatabase/serverless";
import { requireAdmin } from "../../lib/server/admin.js";
import { json, method } from "../../lib/server/http.js";

export default async function handler(req,res){
 if(!method(req,res,["GET"]))return;
 const admin=await requireAdmin(req);if(!admin)return json(res,401,{error:"ابتدا وارد حساب مدیر شوید."});
 const db=process.env.DATABASE_URL||process.env.POSTGRES_URL;if(!db)return json(res,503,{error:"پایگاه‌داده وصل نیست."});
 const id=String(req.query?.id||"");if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return json(res,400,{error:"شناسه معتبر نیست."});
 try{
  const rows=await neon(db)`SELECT evidence_bytes,evidence_mime,evidence_filename,evidence_sha256 FROM cash_payment_requests WHERE id=${id} AND evidence_bytes IS NOT NULL LIMIT 1`;
  if(!rows.length)return json(res,404,{error:"مدرک پرداخت پیدا نشد."});
  const bytes=Buffer.from(rows[0].evidence_bytes);
  res.status(200);res.setHeader("Content-Type",rows[0].evidence_mime);res.setHeader("Content-Length",String(bytes.length));
  res.setHeader("Content-Disposition","inline; filename=\"cash-receipt\"");res.setHeader("Cache-Control","private, no-store, max-age=0");
  res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Content-Security-Policy","default-src 'none'; sandbox");
  return res.end(bytes);
 }catch{return json(res,500,{error:"خواندن مدرک پرداخت ناموفق بود."});}
}
