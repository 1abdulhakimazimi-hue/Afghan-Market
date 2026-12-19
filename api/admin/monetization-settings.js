import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireAdmin } from "../_lib/admin.js";

const KEYS = ["PRICE_FEATURED_APP_AFN", "PRICE_BUSINESS_AD_AFN", "PRICE_GOLD_MEMBERSHIP_AFN", "PAYMENT_INSTRUCTIONS_AFN"];
export default async function handler(req, res) {
  if (!method(req, res, ["GET", "PUT"])) return;
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "برای انجام این کار وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  const sql = neon(databaseUrl);

  if (req.method === "GET") {
    try {
      const rows = await sql`SELECT setting_key, setting_value FROM platform_settings WHERE setting_key = ANY(${KEYS}::varchar[])`;
      const settings = Object.fromEntries(rows.map(row => [row.setting_key, row.setting_value]));
      return json(res, 200, { settings });
    } catch {
      return json(res, 503, { error: "جدول تنظیمات ساخته نشده است؛ migration تنظیمات را اجرا کنید." });
    }
  }

  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const input = req.body || {};
  const prices = {
    PRICE_FEATURED_APP_AFN: String(input.featured_app_price ?? "").trim(),
    PRICE_BUSINESS_AD_AFN: String(input.business_ad_price ?? "").trim(),
    PRICE_GOLD_MEMBERSHIP_AFN: String(input.gold_membership_price ?? "").trim()
  };
  const instructions = String(input.payment_instructions_afn ?? "").trim();
  for (const [key, value] of Object.entries(prices)) {
    if (value && (!/^\d{1,12}$/.test(value) || BigInt(value) < 1n)) {
      return json(res, 400, { error: "قیمت‌ها باید عدد صحیح مثبت به افغانی باشند." });
    }
  }
  if (instructions.length > 2000) return json(res, 400, { error: "دستور پرداخت بیش از حد طولانی است." });

  try {
    await sql`DELETE FROM platform_settings WHERE setting_key = ANY(${KEYS}::varchar[])`;
    for (const [key, value] of Object.entries(prices)) {
      if (value) await sql`INSERT INTO platform_settings (setting_key, setting_value, updated_by)
        VALUES (${key}, ${JSON.stringify(value)}::jsonb, ${admin.email})`;
    }
    if (instructions) await sql`INSERT INTO platform_settings (setting_key, setting_value, updated_by)
      VALUES ('PAYMENT_INSTRUCTIONS_AFN', ${JSON.stringify(instructions)}::jsonb, ${admin.email})`;
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'monetization_settings_updated', 'platform_settings', 'checkout',
        ${JSON.stringify({ configured_prices: Object.keys(prices).filter(k => prices[k]), payment_instructions_set: Boolean(instructions) })}::jsonb)`;
    return json(res, 200, { ok: true, message: "تنظیمات قیمت و روش پرداخت ذخیره شد. خدمات فقط وقتی فعال می‌شوند که قیمت و دستور پرداخت تنظیم شده باشد." });
  } catch {
    return json(res, 500, { error: "ذخیره تنظیمات انجام نشد." });
  }
}
