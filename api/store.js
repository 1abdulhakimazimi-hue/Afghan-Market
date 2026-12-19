import { neon } from "@neondatabase/serverless";
import { json, method } from "./_lib/http.js";

export default async function handler(req, res) {
  const action = String(req.query?.action || "").toLowerCase();

  if (action === "health") {
    if (!method(req, res, ["GET"])) return;
    const databaseConfigured = Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL);
    return json(res, databaseConfigured ? 200 : 503, {
      service: "afghan-store-api",
      status: databaseConfigured ? "ready-for-database-check" : "setup-required",
      databaseConfigured,
      message: databaseConfigured ? "تنظیم دیتابیس موجود است؛ اتصال در درخواست‌های دیتابیس بررسی می‌شود." : "برای فعال‌شدن امکانات واقعی، دیتابیس باید تنظیم شود."
    });
  }

  if (action === "apps") {
    if (!method(req, res, ["GET"])) return;
    const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!databaseUrl) return json(res, 503, { error: "فروشگاه هنوز به دیتابیس وصل نشده است.", apps: [] });
    try {
      const sql = neon(databaseUrl);
      const category = String(req.query?.category || "").trim();
      const search = String(req.query?.q || "").trim().slice(0, 100);
      const rows = await sql`
        SELECT id, name, description, category, version, icon_url, downloads, created_at, is_featured, featured_until
        FROM apps
        WHERE status = 'published'
          AND (${category} = '' OR category = ${category})
          AND (${search} = '' OR name ILIKE ${'%' + search + '%'} OR description ILIKE ${'%' + search + '%'})
        ORDER BY (is_featured AND (featured_until IS NULL OR featured_until > now())) DESC, created_at DESC
        LIMIT 100
      `;
      return json(res, 200, { apps: rows });
    } catch {
      return json(res, 500, { error: "خواندن فهرست برنامه‌ها ممکن نشد.", apps: [] });
    }
  }

  return json(res, 404, { error: "مسیر درخواست پیدا نشد." });
}
