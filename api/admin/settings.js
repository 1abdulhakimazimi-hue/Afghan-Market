import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../../lib/server/http.js";
import { requireAdmin } from "../../lib/server/admin.js";
import { enforceAdminRateLimit } from "../../lib/server/admin-rate-limit.js";

const defaults = {
  store_name: "افغان مارکت",
  default_language: "fa",
  support_email: "",
  max_apk_mb: 300,
  user_reports_enabled: true
};

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST"])) return;
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "برای مدیریت تنظیمات وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });

  try {
    const sql = neon(databaseUrl);
    if (req.method === "POST" && !sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ معتبر نیست." });
    let limit;
    try { limit = await enforceAdminRateLimit(sql, req, admin, req.method === "GET" ? "settings-read" : "settings-write", req.method === "GET" ? 60 : 12, 60); }
    catch { return json(res, 503, { error: "سامانهٔ محدودیت درخواست مدیر موقتاً در دسترس نیست." }); }
    if (!limit.allowed) return json(res, 429, { error: "درخواست‌های مدیریتی بیش از حد مجاز است.", retry_after: limit.retryAfterSeconds });
    if (req.method === "GET") {
      const rows = await sql`SELECT settings FROM store_settings WHERE id = 1`;
      return json(res, 200, { settings: { ...defaults, ...(rows[0]?.settings || {}) } });
    }
    const input = typeof req.body === "object" && req.body ? req.body : {};
    const settings = {
      store_name: String(input.store_name || defaults.store_name).trim().slice(0, 80),
      default_language: ["fa", "ps", "en"].includes(input.default_language) ? input.default_language : "fa",
      support_email: String(input.support_email || "").trim().slice(0, 254),
      max_apk_mb: Math.max(10, Math.min(1024, Number(input.max_apk_mb) || defaults.max_apk_mb)),
      user_reports_enabled: input.user_reports_enabled !== false
    };
    if (!settings.store_name) return json(res, 400, { error: "نام فروشگاه نمی‌تواند خالی باشد." });
    if (settings.support_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.support_email))
      return json(res, 400, { error: "ایمیل پشتیبانی معتبر نیست." });
    await sql`INSERT INTO store_settings (id, settings, updated_by)
      VALUES (1, ${JSON.stringify(settings)}::jsonb, ${admin.email})
      ON CONFLICT (id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = now(), updated_by = EXCLUDED.updated_by`;
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'store_settings_updated', 'store', '1', ${JSON.stringify({ keys: Object.keys(settings) })}::jsonb)`;
    return json(res, 200, { ok: true, settings });
  } catch {
    return json(res, 500, { error: "ذخیره تنظیمات ناموفق بود؛ اتصال پایگاه‌داده را بررسی کنید." });
  }
}
