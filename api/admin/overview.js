import { neon } from "@neondatabase/serverless";
import { json, method } from "../../lib/server/http.js";
import { requireAdmin } from "../../lib/server/admin.js";
import { enforceAdminRateLimit } from "../../lib/server/admin-rate-limit.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET"])) return;
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "برای دیدن آمار وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  try {
    const sql = neon(databaseUrl);
    let limit;
    try { limit = await enforceAdminRateLimit(sql, req, admin, "overview-read", 60, 60); }
    catch { return json(res, 503, { error: "سامانهٔ محدودیت درخواست مدیر موقتاً در دسترس نیست." }); }
    if (!limit.allowed) return json(res, 429, { error: "درخواست‌های مدیریتی بیش از حد مجاز است.", retry_after: limit.retryAfterSeconds });
    const rows = await sql`SELECT
      (SELECT count(*)::int FROM apps) AS total_apps,
      (SELECT count(*)::int FROM apps WHERE status = 'published') AS published_apps,
      (SELECT count(*)::int FROM apps WHERE status = 'pending') AS pending_apps,
      (SELECT count(*)::int FROM users) AS total_users,
      (SELECT count(*)::int FROM reports) AS total_reports,
      (SELECT COALESCE(sum(downloads),0)::bigint FROM apps) AS total_downloads`;
    return json(res, 200, { stats: rows[0] });
  } catch {
    return json(res, 500, { error: "گرفتن آمار واقعی ناموفق بود؛ ساختار دیتابیس را بررسی کنید." });
  }
}