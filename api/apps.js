import { neon } from "@neondatabase/serverless";
import { S3Client, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { get as getBlob } from "@vercel/blob";
import { jwtVerify } from "jose";
import { Readable } from "node:stream";
import { parseByteRange, readByteRange, isValidContentRange } from "../lib/server/byte-range.js";
import { fetchRelease, validReleaseUrl } from "../lib/server/release-download.js";
import { json, method, sameOrigin, cookie } from "../lib/server/http.js";
import { requireAdmin } from "../lib/server/admin.js";
import { clientIp, consumeRateLimit } from "../lib/server/rate-limit.js";
import { hasActiveAuthSession } from "../lib/server/sessions.js";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function storageClient(){
 const S3_ENDPOINT=process.env.S3_ENDPOINT||process.env.AWS_ENDPOINT_URL_S3;
 const S3_BUCKET=process.env.S3_BUCKET;
 const S3_ACCESS_KEY_ID=process.env.S3_ACCESS_KEY_ID||process.env.AWS_ACCESS_KEY_ID;
 const S3_SECRET_ACCESS_KEY=process.env.S3_SECRET_ACCESS_KEY||process.env.AWS_SECRET_ACCESS_KEY;
 return S3_ENDPOINT&&S3_BUCKET&&S3_ACCESS_KEY_ID&&S3_SECRET_ACCESS_KEY
  ?new S3Client({region:process.env.S3_REGION||process.env.AWS_REGION||"us-east-2",endpoint:S3_ENDPOINT,forcePathStyle:true,requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED",credentials:{accessKeyId:S3_ACCESS_KEY_ID,secretAccessKey:S3_SECRET_ACCESS_KEY}}):null;
}
export default async function handler(req,res){
 if(!method(req,res,["GET","POST"]))return;
 const databaseUrl=process.env.DATABASE_URL||process.env.POSTGRES_URL;
 if(!databaseUrl)return json(res,503,{error:"فروشگاه هنوز به دیتابیس وصل نشده است.",apps:[]});
 try{
  const sql=neon(databaseUrl),downloadId=String(req.query?.download_id||"").trim(),appId=String(req.query?.app_id||req.body?.app_id||"").trim();
  if(req.method==="POST"){
   if(!sameOrigin(req))return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
   if(req.body?.type==="report"){
    const reportReason=String(req.body?.reason||"").trim().slice(0,1000),reportEmail=String(req.body?.reporter_email||"").trim().toLowerCase().slice(0,254);
    if(!UUID.test(appId))return json(res,400,{error:"شناسه برنامه معتبر نیست."});
    if(reportReason.length<10)return json(res,400,{error:"لطفاً دلیل گزارش را دست‌کم در ۱۰ حرف توضیح دهید."});
    if(reportEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reportEmail))return json(res,400,{error:"ایمیل واردشده معتبر نیست."});
    let reportLimit;
    try { reportLimit = await consumeRateLimit(sql, "app-report-ip", clientIp(req), 5, 3600); }
    catch { return json(res,503,{error:"سامانهٔ امنیتی ثبت گزارش موقتاً در دسترس نیست."}); }
    if(!reportLimit.allowed)return json(res,429,{error:"تعداد گزارش‌های ثبت‌شده بیش از حد مجاز است؛ بعداً دوباره تلاش کنید.",retry_after:reportLimit.retryAfterSeconds});
    try{
     let setting;
     try {
      setting=await sql`SELECT settings->>'user_reports_enabled' AS enabled FROM store_settings WHERE id=1 LIMIT 1`;
     } catch {
      return json(res,503,{error:"تنظیمات ثبت گزارش در دسترس نیست؛ پایگاه‌داده را بررسی کنید."});
     }
     if(setting[0]?.enabled==='false')return json(res,403,{error:"ثبت گزارش در حال حاضر غیرفعال است."});
     const published=await sql`SELECT id FROM apps WHERE id=${appId} AND status='published' LIMIT 1`;
     if(!published.length)return json(res,404,{error:"برنامه پیدا نشد."});
     const rows=await sql`INSERT INTO reports(app_id,reporter_email,reason) VALUES(${appId},${reportEmail||null},${reportReason}) RETURNING id,created_at`;
     return json(res,201,{ok:true,report:rows[0],message:"گزارش شما ثبت شد و برای بررسی به مدیر فرستاده شد."});
    }catch{return json(res,500,{error:"ثبت گزارش انجام نشد؛ دوباره تلاش کنید."});}
   }
   if(req.body?.type==="announcement"){
    const admin=await requireAdmin(req);if(!admin)return json(res,401,{error:"ابتدا وارد حساب مدیر شوید."});
    const title=String(req.body?.title||"").trim().slice(0,140),body=String(req.body?.body||"").trim().slice(0,3000);
    if(title.length<3||body.length<5)return json(res,400,{error:"عنوان و متن اطلاعیه را کامل وارد کنید."});
    try{
     const rows=await sql`INSERT INTO store_announcements(title,body,created_by) VALUES(${title},${body},${admin.email}) RETURNING id,title,body,created_at,published`;
     return json(res,201,{ok:true,announcement:rows[0],message:"اطلاعیه منتشر شد."});
    }catch{return json(res,500,{error:"ثبت اطلاعیه ناموفق بود."});}
   }
   if(!UUID.test(appId))return json(res,400,{error:"شناسه برنامه معتبر نیست."});
   const token=cookie(req,"afghan_user"),secret=process.env.AUTH_SECRET||"";
   if(!token||secret.length<32)return json(res,401,{error:"برای ثبت نظر، ابتدا وارد حساب کاربری شوید."});
   let userId,userPayload;try{const {payload}=await jwtVerify(token,new TextEncoder().encode(secret),{issuer:"afghan-store",audience:"afghan-store-user"});userPayload=payload;userId=payload.sub;if(!userId||payload.role!=="user")throw new Error("no user");}catch{return json(res,401,{error:"نشست شما معتبر نیست؛ دوباره وارد شوید."});}
   if(!await hasActiveAuthSession(sql,userPayload,"user"))return json(res,401,{error:"نشست شما پایان یافته است؛ دوباره وارد شوید."});
   const activeUser=await sql`SELECT id FROM users WHERE id=${userId} AND status='active' LIMIT 1`;
   if(!activeUser.length)return json(res,403,{error:"این حساب کاربری فعال نیست."});
   let reviewLimit;
   try { reviewLimit = await consumeRateLimit(sql, "app-review-user", userId, 10, 900); }
   catch { return json(res,503,{error:"سامانهٔ امنیتی ثبت نظر موقتاً در دسترس نیست."}); }
   if(!reviewLimit.allowed)return json(res,429,{error:"تعداد نظرهای ثبت‌شده در این بازه بیش از حد مجاز است.",retry_after:reviewLimit.retryAfterSeconds});
   const rating=Number(req.body?.rating),review=String(req.body?.review_text||"").trim().slice(0,1200);
   if(!Number.isInteger(rating)||rating<1||rating>5)return json(res,400,{error:"امتیاز باید بین ۱ تا ۵ باشد."});
   const exists=await sql`SELECT id FROM apps WHERE id=${appId} AND status='published' LIMIT 1`;
   if(!exists.length)return json(res,404,{error:"برنامه پیدا نشد."});
   const saved=await sql`INSERT INTO app_reviews(app_id,user_id,rating,review_text) VALUES(${appId},${userId},${rating},${review})
    ON CONFLICT(app_id,user_id) DO UPDATE SET rating=EXCLUDED.rating,review_text=EXCLUDED.review_text,updated_at=now()
    RETURNING id,rating,review_text,created_at,updated_at`;
   return json(res,200,{ok:true,review:saved[0],message:"نظر شما ثبت شد."});
  }
  if(String(req.query?.reviews||"")==="1"){
   if(!UUID.test(appId))return json(res,400,{error:"شناسه برنامه معتبر نیست."});
   const published=await sql`SELECT id FROM apps WHERE id=${appId} AND status='published' LIMIT 1`;
   if(!published.length)return json(res,404,{error:"برنامه پیدا نشد."});
   const rows=await sql`SELECT r.id,r.rating,r.review_text,r.created_at,r.updated_at,u.display_name AS user_name
    FROM app_reviews r JOIN users u ON u.id=r.user_id WHERE r.app_id=${appId} ORDER BY r.updated_at DESC LIMIT 100`;
   return json(res,200,{reviews:rows});
  }
  if(String(req.query?.announcements||"")==="1"){
   try{
    if(String(req.query?.admin||"")==="1"){
     const admin=await requireAdmin(req);if(!admin)return json(res,401,{error:"ابتدا وارد حساب مدیر شوید."});
     const rows=await sql`SELECT id,title,body,created_at,published FROM store_announcements ORDER BY created_at DESC LIMIT 100`;
     return json(res,200,{announcements:rows});
    }
    const rows=await sql`SELECT id,title,body,created_at FROM store_announcements WHERE published=true ORDER BY created_at DESC LIMIT 50`;
    return json(res,200,{announcements:rows});
   }catch{return json(res,500,{error:"دریافت اطلاعیه‌ها ناموفق بود."});}
  }
  if(downloadId){
   if(!UUID.test(downloadId))return json(res,400,{error:"شناسه برنامه معتبر نیست."});
   let downloadLimit;
   try { downloadLimit = await consumeRateLimit(sql, "apk-download-ip", clientIp(req), 30, 60); }
   catch { return json(res,503,{error:"سامانهٔ امنیتی دریافت فایل موقتاً در دسترس نیست."}); }
   if(!downloadLimit.allowed)return json(res,429,{error:"تعداد دریافت‌ها در این بازه بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید.",retry_after:downloadLimit.retryAfterSeconds});
   const found=await sql`SELECT id,apk_object_key,apk_sha256 FROM apps WHERE id=${downloadId} AND status='published' LIMIT 1`;
   if(!found.length||!found[0].apk_object_key)return json(res,404,{error:"فایل دانلود پیدا نشد."});
   const stored=found[0].apk_object_key;
   const apkSha256=String(found[0].apk_sha256||"").trim().toLowerCase();
   if(!/^[0-9a-f]{64}$/.test(apkSha256))return json(res,409,{error:"برای این فایل هنوز اثر انگشت معتبر SHA-256 ثبت نشده است؛ مدیر باید فایل را دوباره بررسی کند."});
   res.setHeader("X-APK-SHA256",apkSha256);
   if(validReleaseUrl(stored)){
    let upstream;
    try{
     const headers={Accept:"application/octet-stream","User-Agent":"Afghan-Market-Android-Store"};
     if(req.headers?.range)headers.Range=String(req.headers.range);
     if(req.headers?.["if-range"])headers["If-Range"]=String(req.headers["if-range"]);
     upstream=await fetchRelease(stored,{headers});
    }catch{return json(res,502,{error:"اتصال امن به فایل برنامه برقرار نشد؛ نشانی یا مسیر انتقال را بررسی کنید."});}
    if(upstream.status===416){
     res.statusCode=416;
     const contentRange=upstream.headers.get("content-range");
     if(contentRange)res.setHeader("Content-Range",contentRange);
     res.setHeader("Accept-Ranges","bytes");
     try{await upstream.body?.cancel();}catch{}
     return res.end();
    }
    if(!upstream.ok||!upstream.body){
     try{await upstream.body?.cancel();}catch{}
     return json(res,502,{error:"فایل APK در منبع سازنده قابل دریافت نیست."});
    }
    if(!req.headers?.range||/^bytes=0-/i.test(String(req.headers.range).trim()))await sql`UPDATE apps SET downloads=downloads+1 WHERE id=${downloadId}`;
    res.statusCode=upstream.status===206?206:200;
    res.setHeader("Content-Type","application/vnd.android.package-archive");
    const encodedName=new URL(stored).pathname.split("/").pop();let decodedName;try{decodedName=decodeURIComponent(encodedName);}catch{decodedName=encodedName;}const fileName=decodedName.replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,120)||"application.apk";
    res.setHeader("Content-Disposition",`attachment; filename="${fileName}"`);
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    for(const key of ["content-length","content-range","accept-ranges","etag"])if(upstream.headers.get(key))res.setHeader(key==="content-length"?"Content-Length":key==="content-range"?"Content-Range":key==="etag"?"ETag":"Accept-Ranges",upstream.headers.get(key));
    Readable.fromWeb(upstream.body).on("error",()=>res.destroy()).pipe(res);
    return;
   }
   if(/^https?:\/\//i.test(stored))return json(res,400,{error:"نشانی فایل APK معتبر نیست."});
   if(stored.startsWith("apks/")){
    let object;
    try{object=await getBlob(stored,{access:"private"});}
    catch{return json(res,502,{error:"دریافت فایل APK از فضای ذخیره‌سازی ناموفق بود."});}
    if(!object||object.statusCode!==200||!object.stream)return json(res,404,{error:"محتوای فایل APK پیدا نشد."});
    const size=object.blob?.size==null?NaN:Number(object.blob.size);
    const rangeHeader=req.headers?.range;
    let range=rangeHeader?parseByteRange(rangeHeader,size):null;
    if(rangeHeader&&(!range||range.invalid)){
     res.statusCode=416;
     res.setHeader("Content-Range",`bytes */${Number.isSafeInteger(size)&&size>=0?size:"*"}`);
     res.setHeader("Accept-Ranges","bytes");
     return res.end();
    }
    const ifRange=String(req.headers?.["if-range"]||"").trim();
    if(range&&ifRange&&(!object.blob?.etag||ifRange.startsWith("W/")||ifRange!==object.blob.etag))range=null;
    if(!req.headers?.range||/^bytes=0-/i.test(String(req.headers.range).trim()))await sql`UPDATE apps SET downloads=downloads+1 WHERE id=${downloadId}`;
    res.statusCode=range?206:200;
    res.setHeader("Content-Type","application/vnd.android.package-archive");
    const fileName=String(object.blob.pathname.split("/").pop()||"application.apk").replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,120);
    res.setHeader("Content-Disposition",`attachment; filename="${fileName}"`);
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Accept-Ranges","bytes");
    if(Number.isSafeInteger(size)&&size>=0)res.setHeader("Content-Length",String(range?range.length:size));
    if(range)res.setHeader("Content-Range",`bytes ${range.start}-${range.end}/${size}`);
    if(object.blob?.etag)res.setHeader("ETag",object.blob.etag);
    const stream=range?Readable.from(readByteRange(object.stream,range)):Readable.fromWeb(object.stream);
    stream.on("error",()=>res.destroy()).pipe(res);
    return;
   }
   if(!/^s3-apks\/[0-9a-f-]{36}\.apk$/i.test(stored))return json(res,400,{error:"شناسه فایل ذخیره‌شده معتبر نیست."});
   const client=storageClient();if(!client)return json(res,503,{error:"ذخیره‌سازی فایل هنوز وصل نشده است."});
   let object;
   try{
    const params={Bucket:process.env.S3_BUCKET,Key:stored};
    let range=null,objectSize=null,metadata=null;
    if(req.headers?.range){
     metadata=await client.send(new HeadObjectCommand(params));
     objectSize=Number(metadata.ContentLength);
     if(!Number.isSafeInteger(objectSize)||objectSize<0)return json(res,502,{error:"اندازه فایل APK در فضای ذخیره‌سازی معتبر نیست."});
     range=parseByteRange(String(req.headers.range),objectSize);
     if(!range||range.invalid){
      res.statusCode=416;
      res.setHeader("Content-Range",`bytes */${objectSize}`);
      res.setHeader("Accept-Ranges","bytes");
      return res.end();
     }
     const ifRange=String(req.headers?.["if-range"]||"").trim();
     if(ifRange&&(!metadata.ETag||ifRange.startsWith("W/")||ifRange!==metadata.ETag))range=null;
    }
    object=await client.send(new GetObjectCommand({...params,...(range?{Range:`bytes=${range.start}-${range.end}`}:{})}));
    if(!object.Body)return json(res,404,{error:"محتوای فایل APK پیدا نشد."});
    if(range&&(object.$metadata?.httpStatusCode!==206||!isValidContentRange(object.ContentRange,range,objectSize))){
     try{await object.Body.destroy?.();}catch{}
     return json(res,502,{error:"فضای ذخیره‌سازی پاسخ ادامهٔ دانلود را درست تأیید نکرد."});
    }
    if(!req.headers?.range||/^bytes=0-/i.test(String(req.headers.range).trim()))await sql`UPDATE apps SET downloads=downloads+1 WHERE id=${downloadId}`;
    res.statusCode=range?206:200;
    res.setHeader("Content-Type","application/vnd.android.package-archive");
    res.setHeader("Content-Disposition",`attachment; filename="afghan-market-${downloadId}.apk"`);
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Accept-Ranges","bytes");
    if(object.ContentLength!=null)res.setHeader("Content-Length",String(object.ContentLength));
    if(object.ContentRange)res.setHeader("Content-Range",object.ContentRange);
    if(object.ETag)res.setHeader("ETag",object.ETag);
    if(typeof object.Body.pipe==="function"){
     object.Body.on("error",()=>{if(!res.headersSent)json(res,502,{error:"دریافت فایل از فضای ذخیره‌سازی ناموفق بود."});else res.destroy();});
     object.Body.pipe(res);return;
    }
    const bytes=await object.Body.transformToByteArray();return res.end(Buffer.from(bytes));
   }catch(error){
    if(error?.$metadata?.httpStatusCode===404)return json(res,404,{error:"محتوای فایل APK پیدا نشد."});
    return json(res,502,{error:"دریافت فایل از فضای ذخیره‌سازی ناموفق بود."});
   }
  }
  if(appId){
   if(!UUID.test(appId))return json(res,400,{error:"شناسه برنامه معتبر نیست."});
   const rows=await sql`SELECT a.id,a.name,a.description,a.category,a.version,a.package_name,a.icon_url,a.file_size,a.downloads,a.created_at,a.screenshots,a.apk_object_key,a.apk_sha256,
    COALESCE(bp.developer_name,bp.business_name,u.display_name,'تیم افغان مارکت') AS developer_name,
    COALESCE((SELECT ROUND(AVG(r.rating)::numeric,1) FROM app_reviews r WHERE r.app_id=a.id),0) AS rating,
    (SELECT COUNT(*)::int FROM app_reviews r WHERE r.app_id=a.id) AS review_count,
    '/api/apps?download_id='||a.id::text AS download_url
    FROM apps a LEFT JOIN users u ON u.id=a.owner_id LEFT JOIN business_profiles bp ON bp.user_id=a.owner_id WHERE a.id=${appId} AND a.status='published' LIMIT 1`;
   if(!rows.length)return json(res,404,{error:"این برنامه پیدا نشد."});
   const {apk_object_key,...app}=rows[0];
   const downloadAvailable=Boolean(apk_object_key)&&/^[0-9a-f]{64}$/i.test(String(app.apk_sha256||""))&&(!/^https?:\/\//i.test(apk_object_key)||validReleaseUrl(apk_object_key));
   return json(res,200,{app:{...app,download_available:downloadAvailable}});
  }
  const category=String(req.query?.category||"").trim(),search=String(req.query?.q||"").trim().slice(0,100);
  const sort=["popular","rating","newest"].includes(String(req.query?.sort||""))?String(req.query.sort):"newest";
  const limit=Math.max(1,Math.min(200,Number.parseInt(req.query?.limit,10)||100));
  const offset=Math.max(0,Math.min(10000,Number.parseInt(req.query?.offset,10)||0));
  const rows=await sql`SELECT a.id,a.name,a.description,a.category,a.version,a.package_name,a.icon_url,a.file_size,a.downloads,a.created_at,a.screenshots,a.apk_object_key,a.apk_sha256,
   COALESCE((SELECT ROUND(AVG(r.rating)::numeric,1) FROM app_reviews r WHERE r.app_id=a.id),0) AS rating,
   (SELECT COUNT(*)::int FROM app_reviews r WHERE r.app_id=a.id) AS review_count
   FROM apps a WHERE a.status='published'
   AND (${category}='' OR a.category=${category})
   AND (${search}='' OR a.name ILIKE ${'%'+search+'%'} OR a.description ILIKE ${'%'+search+'%'})
   ORDER BY CASE WHEN ${sort}='popular' THEN a.downloads END DESC,
    CASE WHEN ${sort}='rating' THEN COALESCE((SELECT AVG(r2.rating) FROM app_reviews r2 WHERE r2.app_id=a.id),0) END DESC,
    a.created_at DESC LIMIT ${limit} OFFSET ${offset}`;
  return json(res,200,{apps:rows.map(a=>{const available=Boolean(a.apk_object_key)&&/^[0-9a-f]{64}$/i.test(String(a.apk_sha256||""))&&(!/^https?:\/\//i.test(a.apk_object_key)||validReleaseUrl(a.apk_object_key));const {apk_object_key,...app}=a;return {...app,download_available:available,download_url:`/api/apps?download_id=${encodeURIComponent(a.id)}`}})});
 }catch(e){return json(res,500,{error:"خواندن فهرست برنامه‌ها ممکن نشد.",apps:[]});}
}