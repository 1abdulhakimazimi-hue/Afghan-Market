import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireCustomer } from "../_lib/customer.js";

const TYPES = {
  featured_app: { title: "جایگاه ویژه برنامه", key: "PRICE_FEATURED_APP_AFN" },
  business_ad: { title: "تبلیغ تجارتی", key: "PRICE_BUSINESS_AD_AFN" },
  gold_membership: { title: "عضویت طلایی", key: "PRICE_GOLD_MEMBERSHIP_AFN" }
};
const SETTINGS_KEYS = [...Object.values(TYPES).map(x => x.key), "PAYMENT_INSTRUCTIONS_AFN"];
function settingText(value) {
  if (value == null) return "";
  return typeof value === "string" ? value : String(value);
}
async function readSettings(sql) {
  const rows = await sql`SELECT setting_key, setting_value FROM platform_settings WHERE setting_key = ANY(${SETTINGS_KEYS}::varchar[])`;
  return Object.fromEntries(rows.map(row => [row.setting_key, settingText(row.setting_value)]));
}
function validPrice(raw) {
  return /^\d{1,12}$/.test(raw) && BigInt(raw) > 0n;
}
export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST"])) return;
  const user = await requireCustomer(req);
  if (!user) return json(res, 401, { error: "برای ادامه وارد حساب کاربری شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  const sql = neon(databaseUrl);

  if (req.method === "GET") {
    try {
      const [rows, settings] = await Promise.all([
        sql`
          SELECT o.id, o.order_type, o.title, o.amount_minor::text, o.currency,
            o.status, o.created_at, o.paid_at,
            p.status AS payment_status, p.payer_reference, p.created_at AS payment_created_at
          FROM monetization_orders o
          LEFT JOIN LATERAL (
            SELECT status, payer_reference, created_at FROM payment_records
            WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1
          ) p ON true
          WHERE o.customer_id=${user.id}
          ORDER BY o.created_at DESC LIMIT 50
        `,
        readSettings(sql)
      ]);
      const catalog = Object.entries(TYPES).map(([code, item]) => ({
        code, title: item.title, currency: "AFN", amount: settings[item.key] || null,
        available: Boolean(settings[item.key] && settings.PAYMENT_INSTRUCTIONS_AFN)
      }));
      return json(res, 200, { orders: rows, catalog, payment_instructions: settings.PAYMENT_INSTRUCTIONS_AFN || "" });
    } catch {
      return json(res, 503, { error: "تنظیمات یا جدول سفارش‌ها آماده نیست؛ migration ها را اجرا کنید." });
    }
  }

  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const type = String(req.body?.order_type || "");
  const product = TYPES[type];
  if (!product) return json(res, 400, { error: "نوع سفارش معتبر نیست." });
  let settings;
  try { settings = await readSettings(sql); }
  catch { return json(res, 503, { error: "جدول تنظیمات فروشگاه آماده نیست." }); }
  const price = settings[product.key] || "";
  if (!validPrice(price)) return json(res, 503, { error: "قیمت این خدمت هنوز توسط مدیر تنظیم نشده است." });
  if (!settings.PAYMENT_INSTRUCTIONS_AFN) return json(res, 503, { error: "روش دریافت پول هنوز توسط مدیر تنظیم نشده است؛ فعلاً سفارش پرداختی فعال نیست." });

  const appId = String(req.body?.app_id || "");
  if (type === "featured_app") {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(appId)) {
      return json(res, 400, { error: "برای جایگاه ویژه، برنامه خود را انتخاب کنید." });
    }
    const owned = await sql`SELECT id FROM apps WHERE id=${appId}::uuid AND owner_id=${user.id} LIMIT 1`;
    if (!owned.length) return json(res, 404, { error: "برنامه متعلق به حساب شما پیدا نشد." });
  }
  let headline = "", destinationUrl = "";
  if (type === "business_ad") {
    headline = String(req.body?.headline || "").trim();
    destinationUrl = String(req.body?.destination_url || "").trim();
    if (headline.length < 4 || headline.length > 120) return json(res, 400, { error: "عنوان تبلیغ باید بین ۴ تا ۱۲۰ حرف باشد." });
    try {
      const parsed = new URL(destinationUrl);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || destinationUrl.length > 1000) throw new Error("invalid");
    } catch {
      return json(res, 400, { error: "لینک تبلیغ باید یک نشانی معتبر با https باشد." });
    }
  }
  try {
    const rows = await sql`
      WITH new_order AS (
        INSERT INTO monetization_orders
          (customer_id, order_type, title, amount_minor, currency, status, target_app_id)
        VALUES (${user.id}, ${type}, ${product.title}, ${price}::bigint, 'AFN', 'awaiting_payment',
          ${type === "featured_app" ? appId : null}::uuid)
        RETURNING id, order_type, title, amount_minor, currency, status, created_at
      ),
      new_campaign AS (
        INSERT INTO ad_campaigns
          (order_id, advertiser_name, headline, destination_url, placement, status, starts_at, ends_at)
        SELECT id, ${String(user.name || user.email).slice(0,160)}, ${headline}, ${destinationUrl},
          'homepage', 'pending', now(), now() + interval '30 days'
        FROM new_order WHERE order_type='business_ad'
        RETURNING id
      )
      SELECT n.id, n.order_type, n.title, n.amount_minor::text, n.currency, n.status, n.created_at
      FROM new_order n
    `;
    return json(res, 201, { ok: true, order: rows[0], message: "سفارش ساخته شد. شماره پیگیری انتقال را پس از پرداخت ثبت کن." });
  } catch {
    return json(res, 500, { error: "ساخت سفارش انجام نشد." });
  }
}
