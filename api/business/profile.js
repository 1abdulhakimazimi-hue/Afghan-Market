import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { json, method, sameOrigin, cookie } from "../_lib/http.js";

export default async function handler(req,res){
 if(!method(req,res,["GET","POST"]))return;
 if(req.method==="POST"&&!sameOrigin(req))return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
 const token=cookie(req,"afghan_user"),secret=process.env.AUTH_SECRET||"",databaseUrl=process.env.DATABASE_URL||process.env.POSTGRES_URL;
 if(!token||secret.length<32)return json(res,401,{error:"ابتدا وارد حساب کاربری شوید."});
 if(!databaseUrl)return json(res,503,{error:"پایگاه‌داده در دسترس نیست."});
 let userId;
 try{const {payload}=await jwtVerify(token,new TextEncoder().encode(secret),{issuer:"afghan-store",audience:"afghan-store-user"});userId=payload.sub;if(!userId)throw new Error("missing user");}
 catch{return json(res,401,{error:"نشست شما معتبر نیست؛ دوباره وارد شوید."});}
 try{
  const sql=neon(databaseUrl);
  if(req.method==="GET"){
   const rows=await sql`SELECT business_name,developer_name,contact_email,website_url,description,status,created_at FROM business_profiles WHERE user_id=${userId} LIMIT 1`;
   return json(res,200,{business:rows[0]||null});
  }
  const businessName=String(req.body?.business_name||"").trim().slice(0,120);
  const developerName=String(req.body?.developer_name||"").trim().slice(0,120);
  const contactEmail=String(req.body?.contact_email||"").trim().toLowerCase().slice(0,254);
  const website=String(req.body?.website_url||"").trim().slice(0,500);
  const description=String(req.body?.description||"").trim().slice(0,1000);
  if(businessName.length<2||developerName.length<2)return json(res,400,{error:"نام حساب تجاری و نام سازنده باید حداقل ۲ حرف باشد."});
  if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(contactEmail))return json(res,400,{error:"ایمیل تماس معتبر وارد کنید."});
  let validWebsite=null;if(website){try{const u=new URL(website);if(u.protocol!=="https:")throw new Error();validWebsite=u.toString()}catch{return json(res,400,{error:"نشانی وب‌سایت باید با https آغاز شود."});}}
  const rows=await sql`INSERT INTO business_profiles(user_id,business_name,developer_name,contact_email,website_url,description)
   VALUES(${userId},${businessName},${developerName},${contactEmail},${validWebsite},${description})
   ON CONFLICT(user_id) DO UPDATE SET business_name=EXCLUDED.business_name,developer_name=EXCLUDED.developer_name,contact_email=EXCLUDED.contact_email,website_url=EXCLUDED.website_url,description=EXCLUDED.description,updated_at=now()
   RETURNING business_name,developer_name,contact_email,website_url,description,status,created_at`;
  return json(res,200,{ok:true,business:rows[0],message:"حساب تجاری شما ساخته شد. اکنون می‌توانید برنامه ارسال کنید."});
 }catch{return json(res,500,{error:"ساخت یا دریافت حساب تجاری انجام نشد."});}
}
