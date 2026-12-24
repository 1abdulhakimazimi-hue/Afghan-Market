import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../../lib/server/http.js";
import { requireAdmin } from "../../lib/server/admin.js";
import { enforceAdminRateLimit } from "../../lib/server/admin-rate-limit.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "PATCH"])) return;
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "ابتدا وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  const sql = neon(databaseUrl);
  if (req.method !== "GET" && !sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  let limit;
  try { limit = await enforceAdminRateLimit(sql, req, admin, req.method === "GET" ? "reports-read" : "reports-write", req.method === "GET" ? 60 : 12, 60); }
  catch { return json(res, 503, { error: "سامانهٔ محدودیت درخواست مدیر موقتاً در دسترس نیست." }); }
  if (!limit.allowed) return json(res, 429, { error: "درخواست‌های مدیریتی بیش از حد مجاز است.", retry_after: limit.retryAfterSeconds });
  if (req.method === "GET") {
    try {
      const rows = await sql`SELECT r.id, r.reporter_email, r.reason, r.status, r.created_at,
        a.name AS app_name FROM reports r JOIN apps a ON a.id = r.app_id
        ORDER BY r.created_at DESC LIMIT 500`;
      return json(res, 200, { reports: rows });
    } catch { return json(res, 500, { error: "خواندن گزارش‌ها ناموفق بود." }); }
  }
  const id = String(req.body?.id || "");
  const status = String(req.body?.status || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || !["reviewed", "closed"].includes(status))
    return json(res, 400, { error: "اطلاعات وضعیت گزارش معتبر نیست." });
  try {
    const rows = await sql`UPDATE reports SET status = ${status} WHERE id = ${id} RETURNING id, status`;
    if (!rows.length) return json(res, 404, { error: "گزارش پیدا نشد." });
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'report_status_changed', 'report', ${id}, ${JSON.stringify({ status })}::jsonb)`;
    return json(res, 200, { ok: true, report: rows[0] });
  } catch { return json(res, 500, { error: "تغییر وضعیت گزارش ناموفق بود." }); }
}
