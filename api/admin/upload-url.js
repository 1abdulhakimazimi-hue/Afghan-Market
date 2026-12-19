import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireAdmin } from "../_lib/admin.js";

const MAX_BYTES = 200 * 1024 * 1024;
export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "ابتدا وارد حساب مدیر شوید." });
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    return json(res, 503, { error: "ذخیره‌سازی فایل هنوز وصل نشده است؛ تنظیمات سرور ذخیره‌سازی کامل نیست." });
  }
  const name = String(req.body?.file_name || "").trim();
  const type = String(req.body?.content_type || "").trim().toLowerCase();
  const size = Number(req.body?.file_size);
  if (!name.toLowerCase().endsWith(".apk") || type !== "application/vnd.android.package-archive" || !Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES) {
    return json(res, 400, { error: "فقط فایل APK معتبر تا سقف ۲۰۰ مگابایت پذیرفته می‌شود." });
  }
  try {
    const key = `apks/${new Date().toISOString().slice(0,10)}/${randomUUID()}.apk`;
    const client = new S3Client({ region: "auto", endpoint: S3_ENDPOINT, credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY } });
    const command = new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, ContentType: type, ContentLength: size });
    const upload_url = await getSignedUrl(client, command, { expiresIn: 600 });
    return json(res, 200, { upload_url, object_key: key, required_headers: { "Content-Type": type }, expires_in: 600 });
  } catch {
    return json(res, 500, { error: "ساخت لینک امن بارگذاری انجام نشد." });
  }
}
