import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../../lib/server/http.js";
import { requireAdmin } from "../../lib/server/admin.js";
import { enforceAdminRateLimit } from "../../lib/server/admin-rate-limit.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "PATCH"])) return;
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "برای انجام این کار وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده هنوز به پروژه وصل نشده است." });
  const sql = neon(databaseUrl);
  if (req.method !== "GET" && !sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  let limit;
  try { limit = await enforceAdminRateLimit(sql, req, admin, req.method === "GET" ? "submissions-read" : "submissions-write", req.method === "GET" ? 60 : 12, 60); }
  catch { return json(res, 503, { error: "سامانهٔ محدودیت درخواست مدیر موقتاً در دسترس نیست." }); }
  if (!limit.allowed) return json(res, 429, { error: "درخواست‌های مدیریتی بیش از حد مجاز است.", retry_after: limit.retryAfterSeconds });

  if (req.method === "GET") {
    try {
      const rows = await sql`SELECT a.id, a.name, a.category, a.version, a.package_name, a.file_size, a.created_at, a.status,
        u.display_name AS owner_name, u.email AS owner_email, a.apk_object_key AS download_url, a.screenshots
        FROM apps a LEFT JOIN users u ON u.id = a.owner_id
        WHERE a.status = 'pending' ORDER BY a.created_at ASC LIMIT 100`;
      return json(res, 200, { submissions: rows });
    } catch {
      return json(res, 500, { error: "خواندن درخواست‌ها ناموفق بود. ساختار دیتابیس را بررسی کنید." });
    }
  }

  const id = String(req.body?.id || "");
  const decision = String(req.body?.decision || "");
  const reason = String(req.body?.reason || "").trim().slice(0, 1000);
  const apkSha256 = String(req.body?.apk_sha256 || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return json(res, 400, { error: "شناسه درخواست معتبر نیست." });
  }
  if (!["published", "rejected"].includes(decision)) {
    return json(res, 400, { error: "تصمیم تأیید یا رد معتبر نیست." });
  }
  if (decision === "rejected" && !reason) return json(res, 400, { error: "برای رد درخواست، دلیل را بنویسید." });
  if (decision === "published" && !/^[0-9a-f]{64}$/.test(apkSha256)) {
    return json(res, 400, { error: "برای تأیید برنامه، اثر انگشت SHA-256 معتبر فایل APK الزامی است." });
  }

  try {
    const rows = await sql`UPDATE apps SET status = ${decision}, apk_sha256 = CASE WHEN ${decision} = 'published' THEN ${apkSha256}::char(64) ELSE apk_sha256 END,
      rejection_reason = ${decision === "rejected" ? reason : null}, reviewed_at = now()
      WHERE id = ${id} AND status = 'pending' RETURNING id, name, status, apk_sha256`;
    if (!rows.length) return json(res, 404, { error: "درخواست پیدا نشد یا قبلاً بررسی شده است." });
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, ${decision === "published" ? "app_approved" : "app_rejected"}, 'app', ${id}, ${JSON.stringify({ reason })}::jsonb)`;
    return json(res, 200, { ok: true, app: rows[0] });
  } catch {
    return json(res, 500, { error: "ذخیره تصمیم ناموفق بود." });
  }
}
