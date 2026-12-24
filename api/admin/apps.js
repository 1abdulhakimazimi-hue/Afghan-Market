import { neon } from "@neondatabase/serverless";
import { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand, CopyObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID, createHash } from "node:crypto";
import { get as getBlob } from "@vercel/blob";
import { isApkZipHeader } from "../../lib/server/apk-validation.js";
import { validReleaseUrl } from "../../lib/server/release-download.js";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { handleUpload } from "@vercel/blob/client";
import { json, method, sameOrigin } from "../../lib/server/http.js";
import { requireAdmin } from "../../lib/server/admin.js";
import { enforceAdminRateLimit } from "../../lib/server/admin-rate-limit.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function storageClient(){
  const S3_ENDPOINT=process.env.S3_ENDPOINT||process.env.AWS_ENDPOINT_URL_S3;
 const S3_BUCKET=process.env.S3_BUCKET;
 const S3_ACCESS_KEY_ID=process.env.S3_ACCESS_KEY_ID||process.env.AWS_ACCESS_KEY_ID;
 const S3_SECRET_ACCESS_KEY=process.env.S3_SECRET_ACCESS_KEY||process.env.AWS_SECRET_ACCESS_KEY;
  if(!S3_ENDPOINT||!S3_BUCKET||!S3_ACCESS_KEY_ID||!S3_SECRET_ACCESS_KEY)return null;
  return new S3Client({region:process.env.S3_REGION||process.env.AWS_REGION||"us-east-2",endpoint:S3_ENDPOINT,forcePathStyle:true,requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED",credentials:{accessKeyId:S3_ACCESS_KEY_ID,secretAccessKey:S3_SECRET_ACCESS_KEY}});
}
async function hashStoredObject(client, params) {
  const result = await client.send(new GetObjectCommand(params));
  if (!result.Body) throw new Error("Stored object body is missing.");
  const hash = createHash("sha256");
  const header = Buffer.alloc(4);
  let size = 0;
  for await (const chunk of result.Body) {
    const bytes = Buffer.from(chunk);
    if (size < 4) bytes.copy(header, size, 0, Math.min(bytes.length, 4 - size));
    size += bytes.length;
    hash.update(bytes);
  }
  return { size, sha256: hash.digest("hex"), header };
}

async function hashBlobObject(blob) {
  if (!blob?.stream) throw new Error("Private APK blob is missing.");
  const reader = blob.stream.getReader();
  const hash = createHash("sha256");
  const header = Buffer.alloc(4);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const bytes = Buffer.from(value);
      if (size < 4) bytes.copy(header, size, 0, Math.min(bytes.length, 4 - size));
      size += bytes.length;
      hash.update(bytes);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  return { size, sha256: hash.digest("hex"), header };
}

function validSha256(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
}
function validObjectKey(value) {
  return /^(?:apks|s3-apks)\/[a-zA-Z0-9_./-]+\.apk$/i.test(value) &&
    !value.includes("..") && !value.startsWith("/") && !value.includes("\\");
}

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST", "PATCH"])) return;

  // Vercel Blob client-upload token requests and signed completion callbacks
  // share this existing admin route to stay within the serverless-function limit.
  if (req.method === "POST" && ["blob.generate-client-token", "blob.upload-completed"].includes(req.body?.type)) {
    if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
    const uploadAdmin = await requireAdmin(req);
    if (!uploadAdmin) return json(res, 401, { error: "ابتدا وارد حساب مدیر شوید." });
    const uploadDatabaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!uploadDatabaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
    let uploadLimit;
    try { uploadLimit = await enforceAdminRateLimit(neon(uploadDatabaseUrl), req, uploadAdmin, "apps-blob", 12, 60); }
    catch { return json(res, 503, { error: "سامانهٔ محدودیت درخواست مدیر موقتاً در دسترس نیست." }); }
    if (!uploadLimit.allowed) return json(res, 429, { error: "درخواست‌های بارگذاری مدیریتی بیش از حد مجاز است.", retry_after: uploadLimit.retryAfterSeconds });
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
          let maxApkMb = 300;
          const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
          if (databaseUrl) {
            try {
              const settingRows = await neon(databaseUrl)`SELECT settings->>'max_apk_mb' AS max_apk_mb FROM store_settings WHERE id = 1 LIMIT 1`;
              const configured = Number(settingRows[0]?.max_apk_mb);
              if (Number.isFinite(configured) && configured >= 10 && configured <= 1024) maxApkMb = configured;
            } catch { /* use safe default until store settings exist */ }
          }
          return {
            access: "private",
            addRandomSuffix: true,
            allowedContentTypes: ["application/vnd.android.package-archive", "application/octet-stream"],
            maximumSizeInBytes: maxApkMb * 1024 * 1024,
            tokenPayload: JSON.stringify({ admin: uploadAdmin.email })
          };
        },
        onUploadCompleted: async ({ blob, tokenPayload }) => {
          if (!/^apks\/[a-zA-Z0-9._-]{1,120}\.apk$/i.test(blob?.pathname || "") || blob.pathname.includes("..")) {
            throw new Error("مسیر فایل APK معتبر نیست.");
          }
          let uploadClaims;
          try { uploadClaims = JSON.parse(String(tokenPayload || "")); } catch {}
          if (!uploadClaims || typeof uploadClaims.admin !== "string" || !uploadClaims.admin.includes("@")) {
            throw new Error("اطلاعات تأیید بارگذاری معتبر نیست.");
          }
          const activeAdmin = await requireAdmin(req);
          if (!activeAdmin || activeAdmin.email !== uploadClaims.admin.trim().toLowerCase()) {
            throw new Error("نشست مدیر برای تکمیل بارگذاری دیگر معتبر نیست.");
          }
          const stored = await getBlob(blob.pathname, { access: "private" });
          if (!stored || stored.statusCode !== 200 || !stored.stream) {
            throw new Error("فایل بارگذاری‌شده از فضای خصوصی قابل بررسی نیست.");
          }
          const reader = stored.stream.getReader();
          const header = new Uint8Array(4);
          let filled = 0;
          try {
            while (filled < header.length) {
              const { done, value } = await reader.read();
              if (done) break;
              const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
              const take = Math.min(chunk.length, header.length - filled);
              header.set(chunk.subarray(0, take), filled);
              filled += take;
            }
          } finally {
            try { await reader.cancel(); } catch {}
            try { reader.releaseLock(); } catch {}
          }
          if (!isApkZipHeader(header.subarray(0, filled))) {
            throw new Error("فایل انتخاب‌شده ساختار اولیهٔ معتبر APK ندارد.");
          }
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
  if (req.method !== "GET" && !sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  let adminLimit;
  try { adminLimit = await enforceAdminRateLimit(sql, req, admin, req.method === "GET" ? "apps-read" : "apps-write", req.method === "GET" ? 60 : 12, 60); }
  catch { return json(res, 503, { error: "سامانهٔ محدودیت درخواست مدیر موقتاً در دسترس نیست." }); }
  if (!adminLimit.allowed) return json(res, 429, { error: "درخواست‌های مدیریتی بیش از حد مجاز است.", retry_after: adminLimit.retryAfterSeconds });

  if (req.method === "GET") {
    try {
      const rows = await sql`SELECT id, name, description, category, version, status, downloads, created_at, apk_object_key AS download_url, apk_sha256
        FROM apps ORDER BY created_at DESC LIMIT 500`;
      return json(res, 200, { apps: rows });
    } catch {
      return json(res, 500, { error: "خواندن فهرست برنامه‌ها ناموفق بود." });
    }
  }

  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });

  if (req.method === "POST" && req.body?.type === "apps.rehash") {
    const id = String(req.body?.id || "");
    if (!UUID.test(id)) return json(res, 400, { error: "شناسه برنامه معتبر نیست." });
    try {
      const rows = await sql`SELECT id, apk_object_key, file_size FROM apps WHERE id = ${id}::uuid LIMIT 1`;
      if (!rows.length || !rows[0].apk_object_key) return json(res, 404, { error: "فایل برنامه پیدا نشد." });
      const stored = String(rows[0].apk_object_key);
      let integrity;
      if (stored.startsWith("apks/")) {
        const blob = await getBlob(stored, { access: "private" });
        integrity = await hashBlobObject(blob);
      } else if (/^s3-apks\/[0-9a-f-]{36}\.apk$/i.test(stored)) {
        const client = storageClient();
        if (!client) return json(res, 503, { error: "اتصال فضای S3 در این محیط فعال نیست." });
        integrity = await hashStoredObject(client, { Bucket: process.env.S3_BUCKET, Key: stored });
      } else {
        return json(res, 400, { error: "برای فایل GitHub Releases باید SHA-256 را از سازنده دریافت و دستی ثبت کنید." });
      }
      if (!isApkZipHeader(integrity.header) || integrity.size < 4 ||
          (Number(rows[0].file_size) > 0 && Number(rows[0].file_size) !== integrity.size)) {
        return json(res, 400, { error: "ساختار یا اندازه فایل با اطلاعات ثبت‌شده مطابقت ندارد؛ اثر انگشت ذخیره نشد." });
      }
      const updated = await sql`UPDATE apps SET apk_sha256 = ${integrity.sha256} WHERE id = ${id}::uuid RETURNING id, apk_sha256`;
      try {
        await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
          VALUES (${admin.email}, 'admin_app_sha256_recalculated', 'app', ${id}, ${JSON.stringify({ size: integrity.size, sha256: integrity.sha256 })}::jsonb)`;
      } catch {}
      return json(res, 200, { ok: true, app: updated[0], verified_bytes: integrity.size, content_sha256: integrity.sha256 });
    } catch {
      return json(res, 500, { error: "محاسبهٔ SHA-256 فایل خصوصی ناموفق بود." });
    }
  }

  if (req.method === "POST" && req.body?.type === "s3.create-upload") {
    const filename = String(req.body?.filename || "application.apk").trim();
    if (!/^[a-zA-Z0-9_-]{1,100}\.apk$/i.test(filename)) {
      return json(res, 400, { error: "نام فایل APK معتبر نیست." });
    }
    const client = storageClient();
    if (!client) return json(res, 503, { error: "فضای ذخیره‌سازی S3 برای این محیط آزمایشی تنظیم نشده است." });
    const objectKey = `s3-staging/${randomUUID()}.apk`;
    const uploadedBy = admin.email.toLowerCase();
    try {
      const command = new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: objectKey,
        ContentType: "application/vnd.android.package-archive",
        Metadata: { uploadedby: uploadedBy }
      });
      const uploadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
      return json(res, 200, {
        upload_url: uploadUrl,
        object_key: objectKey,
        headers: {
          "Content-Type": "application/vnd.android.package-archive",
          "x-amz-meta-uploadedby": uploadedBy
        }
      });
    } catch {
      return json(res, 503, { error: "ساخت پیوند امن بارگذاری در فضای ذخیره‌سازی ناموفق بود." });
    }
  }

  if (req.method === "POST" && req.body?.type === "s3.finalize-upload") {
    const objectKey = String(req.body?.object_key || "").trim();
    const name = String(req.body?.name || "").trim().slice(0, 120);
    const description = String(req.body?.description || "").trim().slice(0, 3000);
    const category = String(req.body?.category || "").trim().slice(0, 40);
    const version = String(req.body?.version || "").trim().slice(0, 40);
    if (!/^s3-staging\/[0-9a-f-]{36}\.apk$/i.test(objectKey)) {
      return json(res, 400, { error: "شناسه فایل ذخیره‌شده معتبر نیست." });
    }
    if (!name || !category || !version) {
      return json(res, 400, { error: "نام، دسته‌بندی و نسخه برنامه الزامی است." });
    }
    const client = storageClient();
    if (!client) return json(res, 503, { error: "فضای ذخیره‌سازی S3 برای این محیط آزمایشی تنظیم نشده است." });

    const params = { Bucket: process.env.S3_BUCKET, Key: objectKey };
    let ownsObject = false, appCreated = false, finalObjectKey = null, stagingDeleted = false;
    try {
      const head = await client.send(new HeadObjectCommand(params));
      ownsObject = String(head.Metadata?.uploadedby || "").toLowerCase() === admin.email.toLowerCase();
      if (!ownsObject) return json(res, 403, { error: "این فایل توسط نشست مدیر فعلی بارگذاری نشده است." });
      const size = Number(head.ContentLength);
      let maxApkMb = 300;
      try {
        const settingRows = await sql`SELECT settings->>'max_apk_mb' AS max_apk_mb FROM store_settings WHERE id = 1 LIMIT 1`;
        const configured = Number(settingRows[0]?.max_apk_mb);
        if (Number.isFinite(configured) && configured >= 10 && configured <= 1024) maxApkMb = configured;
      } catch {}
      if (!Number.isSafeInteger(size) || size < 4 || size > maxApkMb * 1024 * 1024) {
        await client.send(new DeleteObjectCommand(params));
        return json(res, 400, { error: "اندازه فایل APK معتبر نیست یا از سقف مجاز بیشتر است." });
      }
      if (!["application/vnd.android.package-archive", "application/octet-stream"].includes(String(head.ContentType || "").toLowerCase())) {
        await client.send(new DeleteObjectCommand(params));
        return json(res, 400, { error: "نوع محتوای فایل با APK سازگار نیست." });
      }
      const probe = await client.send(new GetObjectCommand({ ...params, Range: "bytes=0-3" }));
      if (!probe.Body || probe.$metadata?.httpStatusCode !== 206) {
        await client.send(new DeleteObjectCommand(params));
        return json(res, 400, { error: "فضای ذخیره‌سازی نتوانست سرآغاز فایل را برای تأیید بخواند." });
      }
      const signature = await probe.Body.transformToByteArray();
      if (!isApkZipHeader(signature)) {
        await client.send(new DeleteObjectCommand(params));
        return json(res, 400, { error: "فایل انتخاب‌شده ساختار اولیهٔ معتبر APK ندارد." });
      }

      // Publish a server-owned copy. The short-lived browser PUT URL can only
      // write the staging key and can never overwrite the file served to users.
      finalObjectKey = `s3-apks/${randomUUID()}.apk`;
      await client.send(new CopyObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: finalObjectKey,
        CopySource: `${process.env.S3_BUCKET}/${objectKey}`,
        MetadataDirective: "REPLACE",
        ContentType: "application/vnd.android.package-archive",
        Metadata: { uploadedby: admin.email.toLowerCase() }
      }));
      const [stagingIntegrity, publishedIntegrity] = await Promise.all([
        hashStoredObject(client, params),
        hashStoredObject(client, { Bucket: process.env.S3_BUCKET, Key: finalObjectKey })
      ]);
      if (stagingIntegrity.size !== size || publishedIntegrity.size !== size ||
          stagingIntegrity.sha256 !== publishedIntegrity.sha256 ||
          !isApkZipHeader(publishedIntegrity.header)) {
        throw new Error("Staged and published APK contents failed full integrity verification.");
      }
      const integrityCheck = { verified: true, size: publishedIntegrity.size, sha256: publishedIntegrity.sha256 };
      try {
        await client.send(new DeleteObjectCommand(params));
        stagingDeleted = true;
      } catch {}

      const duplicate = await sql`SELECT id FROM apps WHERE apk_object_key = ${finalObjectKey} LIMIT 1`;
      if (duplicate.length) {
        try { await client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: finalObjectKey })); } catch {}
        finalObjectKey = null;
        return json(res, 409, { error: "این فایل قبلاً به فروشگاه افزوده شده است." });
      }
      const rows = await sql`INSERT INTO apps (name, description, category, version, apk_object_key, apk_sha256, status, reviewed_at, file_size)
        VALUES (${name}, ${description}, ${category}, ${version}, ${finalObjectKey}, ${integrityCheck.sha256}, 'published', now(), ${size})
        RETURNING id, name, category, version, status, created_at, apk_sha256`;
      appCreated = true;
      let auditRecorded = true;
      try {
        await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
          VALUES (${admin.email}, 'admin_app_created', 'app', ${rows[0].id}, ${JSON.stringify({ name, storage: "neon_s3", file_size: size })}::jsonb)`;
      } catch { auditRecorded = false; }
      return json(res, 201, {
        ok: true,
        app: rows[0],
        message: "فایل APK در فضای ذخیره‌سازی خصوصی ثبت شد.",
        audit_warning: auditRecorded ? null : "ثبت رویداد ممیزی انجام نشد.",
        storage_cleanup_warning: stagingDeleted ? null : "پاک‌سازی فایل موقت نیازمند بررسی است.",
        integrity_verified: integrityCheck?.verified ?? false,
        verified_bytes: integrityCheck?.size ?? null,
        content_sha256: integrityCheck?.sha256 ?? null
      });
    } catch {
      if (!appCreated && finalObjectKey) {
        try { await client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: finalObjectKey })); } catch {}
      }
      if (ownsObject && !stagingDeleted) {
        try { await client.send(new DeleteObjectCommand(params)); } catch {}
      }
      return json(res, 500, { error: "بررسی یا ثبت فایل APK در فضای ذخیره‌سازی ناموفق بود." });
    }
  }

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
    let apkSha256 = req.body?.apk_sha256 == null ? null : String(req.body.apk_sha256).trim().toLowerCase();
    if (apkSha256 !== null && !validSha256(apkSha256)) return json(res, 400, { error: "اثر انگشت SHA-256 باید دقیقاً ۶۴ رقم هگزادسیمال باشد." });
    if (status === "published" && apkSha256 === null) {
      const current = await sql`SELECT apk_sha256 FROM apps WHERE id = ${id}::uuid LIMIT 1`;
      const existingSha = String(current[0]?.apk_sha256 || "").trim().toLowerCase();
      if (validSha256(existingSha)) apkSha256 = existingSha;
    }
    if ((downloadUrl !== null || status === "published") && !validSha256(apkSha256)) return json(res, 400, { error: "برای انتشار یا تغییر فایل، مقدار SHA-256 معتبر الزامی است." });
    if (name !== null && !name || category !== null && !category || version !== null && !version) {
      return json(res, 400, { error: "نام، دسته‌بندی و نسخه نمی‌توانند خالی باشند." });
    }
    if (downloadUrl !== null && !validReleaseUrl(downloadUrl)) {
      return json(res, 400, { error: "لینک باید لینک مستقیم APK از GitHub Releases باشد." });
    }
    try {
      const rows = await sql`UPDATE apps SET
        name = COALESCE(${name}::varchar(120), name),
        description = COALESCE(${description}::text, description),
        category = COALESCE(${category}::varchar(40), category),
        version = COALESCE(${version}::varchar(40), version),
        apk_object_key = COALESCE(${downloadUrl}::text, apk_object_key),
        apk_sha256 = COALESCE(${apkSha256}::char(64), apk_sha256),
        status = COALESCE(${status}::varchar(20), status),
        reviewed_at = CASE WHEN ${status}::varchar(20) IS NULL THEN reviewed_at ELSE now() END
        WHERE id = ${id}::uuid
        RETURNING id, name, description, category, version, status, downloads, created_at, apk_object_key AS download_url`;
      if (!rows.length) return json(res, 404, { error: "برنامه پیدا نشد." });
      let auditRecorded = true;
      try {
        await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
          VALUES (${admin.email}, 'admin_app_updated', 'app', ${id}, ${JSON.stringify({ status, name_changed: name !== null, version_changed: version !== null })}::jsonb)`;
      } catch {
        auditRecorded = false;
      }
      return json(res, 200, { ok: true, app: rows[0], audit_warning: auditRecorded ? null : "ثبت رویداد ممیزی انجام نشد." });
    } catch (error) {
      console.error("admin apps PATCH failed", { code: error?.code || null, message: String(error?.message || "unknown").slice(0, 300) });
      return json(res, 500, { error: "ذخیره تغییرات برنامه ناموفق بود." });
    }
  }

  const name = String(req.body?.name || "").trim().slice(0, 120);
  const description = String(req.body?.description || "").trim().slice(0, 3000);
  const category = String(req.body?.category || "").trim().slice(0, 40);
  const version = String(req.body?.version || "").trim().slice(0, 40);
  const objectKey = String(req.body?.object_key || "").trim();
  const downloadUrl = String(req.body?.download_url || "").trim();
  let apkSha256 = String(req.body?.apk_sha256 || "").trim().toLowerCase();
  if (!name || !category || !version || (!objectKey && !downloadUrl)) {
    return json(res, 400, { error: "نام، دسته‌بندی، نسخه و فایل APK الزامی است." });
  }
  if (objectKey && (!validObjectKey(objectKey) || !objectKey.startsWith("apks/"))) {
    return json(res, 400, { error: "شناسه فایل ذخیره‌شده معتبر نیست." });
  }
  if (!objectKey && !validReleaseUrl(downloadUrl)) {
    return json(res, 400, { error: "لینک باید لینک مستقیم APK از GitHub Releases باشد." });
  }
  const storedValue = objectKey || downloadUrl;
  try {
    if (objectKey) {
      const blob = await getBlob(objectKey, { access: "private" });
      const integrity = await hashBlobObject(blob);
      if (!isApkZipHeader(integrity.header) || integrity.size < 4) return json(res, 400, { error: "فایل خصوصی ساختار APK معتبر ندارد." });
      apkSha256 = integrity.sha256;
    } else if (!validSha256(apkSha256)) {
      return json(res, 400, { error: "برای فایل GitHub Releases مقدار SHA-256 معتبر الزامی است." });
    }
    const rows = await sql`INSERT INTO apps (name, description, category, version, apk_object_key, apk_sha256, status, reviewed_at)
      VALUES (${name}, ${description}, ${category}, ${version}, ${storedValue}, ${apkSha256}, 'published', now())
      RETURNING id, name, category, version, status, created_at, apk_sha256`;
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'admin_app_created', 'app', ${rows[0].id}, ${JSON.stringify({ name, storage: objectKey ? "private_object" : "github_release" })}::jsonb)`;
    return json(res, 201, { ok: true, app: rows[0] });
  } catch {
    return json(res, 500, { error: "ثبت برنامه ناموفق بود. ساختار دیتابیس را بررسی کنید." });
  }
}
