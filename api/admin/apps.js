import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireAdmin } from "../_lib/admin.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST"])) return;
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "ابتدا وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  const sql = neon(databaseUrl);

  if (req.method === "GET") {
    try {
      const rows = await sql`SELECT id, name, category, version, status, created_at, apk_object_key AS download_url
        FROM apps ORDER BY created_at DESC LIMIT 500`;
      return json(res, 200, { apps: rows });
    } catch {
      return json(res, 500, { error: "خواندن فهرست برنامه‌ها ناموفق بود." });
    }
  }

  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const name = String(req.body?.name || "").trim().slice(0, 120);
  const description = String(req.body?.description || "").trim().slice(0, 3000);
  const category = String(req.body?.category || "").trim().slice(0, 40);
  const version = String(req.body?.version || "").trim().slice(0, 40);
  const objectKey = String(req.body?.object_key || "").trim();
  const downloadUrl = String(req.body?.download_url || "").trim();

  if (!name || !category || !version || (!objectKey && !downloadUrl)) {
    return json(res, 400, { error: "نام، دسته‌بندی، نسخه و فایل APK الزامی است." });
  }
  if (objectKey && (!/^apks\/[a-zA-Z0-9_./-]+\.apk$/.test(objectKey) || objectKey.includes("..") || objectKey.startsWith("/") || objectKey.includes("\\"))) {
    return json(res, 400, { error: "شناسهٔ فایل ذخیره‌شده معتبر نیست." });
  }
  let parsed = null;
  if (!objectKey) {
    try { parsed = new URL(downloadUrl); } catch {
      return json(res, 400, { error: "لینک دانلود معتبر نیست." });
    }
    if (parsed.protocol !== "https:") return json(res, 400, { error: "لینک دانلود باید با https آغاز شود." });
  }
  const storedValue = objectKey || downloadUrl;
  try {
    const rows = await sql`INSERT INTO apps (name, description, category, version, apk_object_key, status, reviewed_at)
      VALUES (${name}, ${description}, ${category}, ${version}, ${storedValue}, 'published', now())
      RETURNING id, name, category, version, status, created_at`;
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'admin_app_created', 'app', ${rows[0].id}, ${JSON.stringify({ name, storage: objectKey ? "private_object" : "https_url", download_host: parsed?.hostname || null })}::jsonb)`;
    return json(res, 201, { ok: true, app: rows[0] });
  } catch {
    return json(res, 500, { error: "ثبت برنامه ناموفق بود. ساختار دیتابیس را بررسی کنید." });
  }
}
