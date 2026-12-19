import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireAdmin } from "../_lib/admin.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "ابتدا وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });

  const name = String(req.body?.name || "").trim().slice(0, 120);
  const description = String(req.body?.description || "").trim().slice(0, 3000);
  const category = String(req.body?.category || "").trim().slice(0, 40);
  const version = String(req.body?.version || "").trim().slice(0, 40);
  const downloadUrl = String(req.body?.download_url || "").trim();
  if (!name || !category || !version || !downloadUrl) {
    return json(res, 400, { error: "نام، دسته‌بندی، نسخه و لینک دانلود الزامی است." });
  }
  let parsed;
  try { parsed = new URL(downloadUrl); } catch {
    return json(res, 400, { error: "لینک دانلود معتبر نیست." });
  }
  if (parsed.protocol !== "https:") return json(res, 400, { error: "لینک دانلود باید با https آغاز شود." });
  try {
    const sql = neon(databaseUrl);
    const rows = await sql`INSERT INTO apps (name, description, category, version, apk_object_key, status, reviewed_at)
      VALUES (${name}, ${description}, ${category}, ${version}, ${downloadUrl}, 'published', now())
      RETURNING id, name, category, version, status`;
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'admin_app_created', 'app', ${rows[0].id}, ${JSON.stringify({ name, download_host: parsed.hostname })}::jsonb)`;
    return json(res, 201, { ok: true, app: rows[0] });
  } catch {
    return json(res, 500, { error: "ثبت برنامه ناموفق بود. ساختار دیتابیس را بررسی کنید." });
  }
}
