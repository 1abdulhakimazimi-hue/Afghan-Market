import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { json, method, sameOrigin, cookie } from "./_lib/http.js";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export default async function handler(req,res){
 if(!method(req,res,["GET","POST"]))return;
 const db=process.env.DATABASE_URL||process.env.POSTGRES_URL;
 if(!db)return json(res,503,{error:"پایگاه‌داده در دسترس نیست."});
 const appId=String(req.query?.app_id||req.body?.app_id||"");
 if(!UUID.test(appId))return json(res,400,{error:"شناسه برنامه معتبر نیست."});
 const sql=neon(db);
 if(req.method==="GET"){
  try{
   const rows=await sql`SELECT r.id,r.rating,r.review_text,r.created_at,u.display_name AS user_name
    FROM app_reviews r JOIN users u ON u.id=r.user_id
    WHERE r.app_id=${appId} ORDER BY r.created_at DESC LIMIT 100`;
   return json(res,200,{reviews:rows});
  }catch{return json(res,500,{error:"خواندن نظرات ناموفق بود."});}
 }
 if(!sameOrigin(req))return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
 const token=cookie(req,"afghan_user"),secret=process.env.AUTH_SECRET||"";
 if(!token||secret.length<32)return json(res,401,{error:"برای ثبت نظر، ابتدا وارد حساب کاربری شوید."});
 let userId;
 try{const {payload}=await jwtVerify(token,new TextEncoder().encode(secret),{issuer:"afghan-store",audience:"afghan-store-user"});userId=payload.sub;if(!userId)throw new Error("no user");}
 catch{return json(res,401,{error:"نشست شما معتبر نیست؛ دوباره وارد شوید."});}
 const rating=Number(req.body?.rating),review=String(req.body?.review_text||"").trim().slice(0,1200);
 if(!Number.isInteger(rating)||rating<1||rating>5)return json(res,400,{error:"امتیاز باید بین ۱ تا ۵ باشد."});
 try{
  const exists=await sql`SELECT id FROM apps WHERE id=${appId} AND status='published' LIMIT 1`;
  if(!exists.length)return json(res,404,{error:"برنامه پیدا نشد."});
  const rows=await sql`INSERT INTO app_reviews(app_id,user_id,rating,review_text)
   VALUES(${appId},${userId},${rating},${review})
   ON CONFLICT(app_id,user_id) DO UPDATE SET rating=EXCLUDED.rating,review_text=EXCLUDED.review_text,updated_at=now()
   RETURNING id,rating,review_text,created_at`;
  return json(res,200,{ok:true,review:rows[0],message:"نظر شما ثبت شد."});
 }catch{return json(res,500,{error:"ثبت نظر انجام نشد؛ دوباره تلاش کنید."});}
}