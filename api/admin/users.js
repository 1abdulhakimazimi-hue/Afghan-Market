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
  try { limit = await enforceAdminRateLimit(sql, req, admin, req.method === "GET" ? "users-read" : "users-write", req.method === "GET" ? 60 : 12, 60); }
  catch { return json(res, 503, { error: "سامانهٔ محدودیت درخواست مدیر موقتاً در دسترس نیست." }); }
  if (!limit.allowed) return json(res, 429, { error: "درخواست‌های مدیریتی بیش از حد مجاز است.", retry_after: limit.retryAfterSeconds });
  if (req.method === "GET") {
    try {
      const rows = await sql`SELECT u.id, u.display_name, u.email, u.status, u.created_at,
        (SELECT count(*)::int FROM apps a WHERE a.owner_id = u.id) AS app_count
        FROM users u WHERE u.role <> 'admin' ORDER BY u.created_at DESC LIMIT 500`;
      return json(res, 200, { users: rows });
    } catch { return json(res, 500, { error: "خواندن کاربران ناموفق بود." }); }
  }
  const id = String(req.body?.id || "");
  const status = String(req.body?.status || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || !["active", "suspended"].includes(status))
    return json(res, 400, { error: "اطلاعات تغییر وضعیت معتبر نیست." });
  try {
    const rows = await sql`WITH updated AS (
        UPDATE users SET status = ${status}
        WHERE id = ${id} AND role <> 'admin'
        RETURNING id, status
      ),
      revoked AS (
        UPDATE auth_sessions SET revoked_at = now()
        WHERE user_id IN (SELECT id FROM updated)
          AND ${status} = 'suspended' AND revoked_at IS NULL
        RETURNING jti
      )
      SELECT id, status FROM updated`;
    if (!rows.length) return json(res, 404, { error: "کاربر پیدا نشد." });
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'user_status_changed', 'user', ${id}, ${JSON.stringify({ status })}::jsonb)`;
    return json(res, 200, { ok: true, user: rows[0] });
  } catch { return json(res, 500, { error: "تغییر وضعیت کاربر ناموفق بود." }); }
}
