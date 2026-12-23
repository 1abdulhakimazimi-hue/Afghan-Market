import { neon } from "@neondatabase/serverless";
import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { handleUpload } from "@vercel/blob/client";
import { json, method, sameOrigin } from "../../lib/server/http.js";
import { requireAdmin } from "../../lib/server/admin.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validApkUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "github.com" &&
      /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases\/download\/[A-Za-z0-9_.-]+\/[^/]+\.apk$/i.test(url.pathname);
  } catch { return false; }
}
function storageClient(){
  const {S3_ENDPOINT,S3_BUCKET,S3_ACCESS_KEY_ID,S3_SECRET_ACCESS_KEY}=process.env;
  if(!S3_ENDPOINT||!S3_BUCKET||!S3_ACCESS_KEY_ID||!S3_SECRET_ACCESS_KEY)return null;
  return new S3Client({region:process.env.S3_REGION||"us-east-1",endpoint:S3_ENDPOINT,forcePathStyle:true,credentials:{accessKeyId:S3_ACCESS_KEY_ID,secretAccessKey:S3_SECRET_ACCESS_KEY}});
}
function validObjectKey(value) {
  return /^(?:r2:)?apks\/[a-zA-Z0-9_./-]+\.apk$/.test(value) &&
    !value.includes("..") && !value.startsWith("/") && !value.includes("\\");
}

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST", "PATCH"])) return;

  // Vercel Blob client-upload token requests and signed completion callbacks
  // share this existing admin route to stay within the serverless-function limit.
  if (req.method === "POST" && ["blob.generate-client-token", "blob.upload-completed"].includes(req.body?.type)) {
    try {
      const result = await handleUpload({
        body: req.body,
        request: req,
        onBeforeGenerateToken: async (pathname) => {
          if (!sameOrigin(req)) throw new Error("درخواست از مبدأ مجاز نیست.");
          const uploadAdmin = await requireAdmin(req);
          if (!uploadAdmin) throw new Error("ابتدا وارد حساب مدیر شوید.");
          if (!/^apks\/[a-zA-Z0-9._-]{1,120}\.apk$/i.test(pathname) || pathname.includes("..")) {
            throw new Error("نام فایل APK معتبر نیست.");
          }
          return {
            access: "private",
            addRandomSuffix: true,
            allowedContentTypes: ["application/vnd.android.package-archive", "application/octet-stream"],
            maximumSizeInBytes: 300 * 1024 * 1024,
            tokenPayload: JSON.stringify({ admin: uploadAdmin.email })
          };
        },
        onUploadCompleted: async ({ blob, tokenPayload }) => {
          if (!blob?.pathname?.startsWith("apks/") || !blob.pathname.toLowerCase().endsWith(".apk")) {
            throw new Error("مسیر فایل APK معتبر نیست.");
          }
          if (!tokenPayload) throw new Error("اطلاعات تأیید بارگذاری موجود نیست.");
        }
      });
      return json(res, 200, result);
    } catch (error) {
      return json(res, 400, { error: error?.message || "بارگذاری فایل APK ناموفق بود." });
    }
  }

  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "ابتدا وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  const sql = neon(databaseUrl);

  if (req.method === "GET") {
    try {
      const rows = await sql`SELECT id, name, description, category, version, status, downloads, created_at, apk_object_key AS download_url
        FROM apps ORDER BY created_at DESC LIMIT 500`;
      return json(res, 200, { apps: rows });
    } catch {
      return json(res, 500, { error: "خواندن فهرست برنامه‌ها ناموفق بود." });
    }
  }

  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });

  if (req.method === "PATCH") {
    const id = String(req.body?.id || "");
    if (!UUID.test(id)) return json(res, 400, { error: "شناسه برنامه معتبر نیست." });
    const status = req.body?.status == null ? null : String(req.body.status);
    if (status && !["published", "suspended"].includes(status)) {
      return json(res, 400, { error: "وضعیت برنامه معتبر نیست." });
    }
    const name = req.body?.name == null ? null : String(req.body.name).trim().slice(0, 120);
    const description = req.body?.description == null ? null : String(req.body.description).trim().slice(0, 3000);
    const category = req.body?.category == null ? null : String(req.body.category).trim().slice(0, 40);
    const version = req.body?.version == null ? null : String(req.body.version).trim().slice(0, 40);
    const downloadUrl = req.body?.download_url == null ? null : String(req.body.download_url).trim();
    if (name !== null && !name || category !== null && !category || version !== null && !version) {
      return json(res, 400, { error: "نام، دسته‌بندی و نسخه نمی‌توانند خالی باشند." });
    }
    if (downloadUrl !== null && !validApkUrl(downloadUrl)) {
      return json(res, 400, { error: "لینک باید لینک مستقیم APK از GitHub Releases باشد." });
    }
    try {
      const rows = await sql`UPDATE apps SET
        name = COALESCE(${name}, name),
        description = COALESCE(${description}, description),
        category = COALESCE(${category}, category),
        version = COALESCE(${version}, version),
        apk_object_key = COALESCE(${downloadUrl}, apk_object_key),
        status = COALESCE(${status}, status),
        reviewed_at = CASE WHEN ${status} IS NULL THEN reviewed_at ELSE now() END
        WHERE id = ${id}
        RETURNING id, name, description, category, version, status, downloads, created_at, apk_object_key AS download_url`;
      if (!rows.length) return json(res, 404, { error: "برنامه پیدا نشد." });
      await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
        VALUES (${admin.email}, 'admin_app_updated', 'app', ${id}, ${JSON.stringify({ status, name_changed: name !== null, version_changed: version !== null })}::jsonb)`;
      return json(res, 200, { ok: true, app: rows[0] });
    } catch {
      return json(res, 500, { error: "ذخیره تغییرات برنامه ناموفق بود." });
    }
  }

  if (req.body?.action === "create-upload-url") {
    const client = storageClient();
    if (!client) return json(res, 503, { error: "فضای ذخیره‌سازی اختصاصی هنوز وصل نشده است." });
    const fileName = String(req.body?.file_name || "application.apk").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
    const fileSize = Number(req.body?.file_size);
    if (!fileName.toLowerCase().endsWith(".apk") || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > 300 * 1024 * 1024) {
      return json(res, 400, { error: "فایل APK باید معتبر و حداکثر ۳۰۰ مگابایت باشد." });
    }
    const key = `apks/${crypto.randomUUID()}.apk`;
    try {
      const uploadUrl = await getSignedUrl(client, new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        ContentType: "application/vnd.android.package-archive"
      }), { expiresIn: 600 });
      return json(res, 200, {
        ok: true,
        upload_url: uploadUrl,
        object_key: `r2:${key}`,
        headers: { "Content-Type": "application/vnd.android.package-archive" }
      });
    } catch {
      return json(res, 500, { error: "ساخت لینک امن بارگذاری ناموفق بود." });
    }
  }

  const name = String(req.body?.name || "").trim().slice(0, 120);
  const description = String(req.body?.description || "").trim().slice(0, 3000);
  const category = String(req.body?.category || "").trim().slice(0, 40);
  const version = String(req.body?.version || "").trim().slice(0, 40);
  const objectKey = String(req.body?.object_key || "").trim();
  const downloadUrl = String(req.body?.download_url || "").trim();
  if (!name || !category || !version || (!objectKey && !downloadUrl)) {
    return json(res, 400, { error: "نام، دسته‌بندی، نسخه و فایل APK الزامی است." });
  }
  if (objectKey && !validObjectKey(objectKey)) {
    return json(res, 400, { error: "شناسه فایل ذخیره‌شده معتبر نیست." });
  }
  if (!objectKey && !validApkUrl(downloadUrl)) {
    return json(res, 400, { error: "لینک باید لینک مستقیم APK از GitHub Releases باشد." });
  }
  if (objectKey.startsWith("r2:")) {
    const client = storageClient();
    if (!client) return json(res, 503, { error: "فضای ذخیره‌سازی اختصاصی وصل نیست." });
    try {
      const head = await client.send(new HeadObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: objectKey.slice(3)
      }));
      if (!Number.isSafeInteger(Number(head.ContentLength)) || Number(head.ContentLength) < 1 || Number(head.ContentLength) > 300 * 1024 * 1024) {
        return json(res, 400, { error: "اندازه فایل ذخیره‌شده معتبر نیست." });
      }
      if (head.ContentType && head.ContentType !== "application/vnd.android.package-archive") {
        return json(res, 400, { error: "نوع فایل ذخیره‌شده APK نیست." });
      }
    } catch {
      return json(res, 400, { error: "فایل هنوز به‌طور کامل در فضای ذخیره‌سازی بارگذاری نشده است." });
    }
  }
  const storedValue = objectKey || downloadUrl;
  try {
    const rows = await sql`INSERT INTO apps (name, description, category, version, apk_object_key, status, reviewed_at)
      VALUES (${name}, ${description}, ${category}, ${version}, ${storedValue}, 'published', now())
      RETURNING id, name, category, version, status, created_at`;
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'admin_app_created', 'app', ${rows[0].id}, ${JSON.stringify({ name, storage: objectKey ? "private_object" : "github_release" })}::jsonb)`;
    return json(res, 201, { ok: true, app: rows[0] });
  } catch {
    return json(res, 500, { error: "ثبت برنامه ناموفق بود. ساختار دیتابیس را بررسی کنید." });
  }
}
