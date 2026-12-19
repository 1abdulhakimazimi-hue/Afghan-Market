import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireCustomer } from "../_lib/customer.js";

const TYPES = {
  featured_app: { title: "جایگاه ویژه برنامه", env: "PRICE_FEATURED_APP_AFN" },
  business_ad: { title: "تبلیغ تجارتی", env: "PRICE_BUSINESS_AD_AFN" },
  gold_membership: { title: "عضویت طلایی", env: "PRICE_GOLD_MEMBERSHIP_AFN" }
};
function configuredPrice(envName) {
  const raw = String(process.env[envName] || "");
  if (!/^\d{1,12}$/.test(raw) || BigInt(raw) < 1n) return null;
  return raw;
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
      const rows = await sql`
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
      `;
      const catalog = Object.entries(TYPES).map(([code, item]) => ({
        code, title: item.title, currency: "AFN", amount: configuredPrice(item.env),
        available: Boolean(configuredPrice(item.env))
      }));
      return json(res, 200, { orders: rows, catalog, payment_instructions: process.env.PAYMENT_INSTRUCTIONS_AFN || "" });
    } catch {
      return json(res, 503, { error: "ساختار سفارش‌ها آماده نیست؛ migration درآمدزایی را اجرا کنید." });
    }
  }

  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const type = String(req.body?.order_type || "");
  const product = TYPES[type];
  if (!product) return json(res, 400, { error: "نوع سفارش معتبر نیست." });
  const price = configuredPrice(product.env);
  if (!price) return json(res, 503, { error: "قیمت این خدمت هنوز توسط مدیر تنظیم نشده است." });
  const appId = String(req.body?.app_id || "");
  if (type === "featured_app") {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(appId)) {
      return json(res, 400, { error: "برای جایگاه ویژه، برنامه خود را انتخاب کنید." });
    }
    const owned = await sql`SELECT id FROM apps WHERE id=${appId}::uuid AND owner_id=${user.id} LIMIT 1`;
    if (!owned.length) return json(res, 404, { error: "برنامه متعلق به حساب شما پیدا نشد." });
  }
  try {
    const rows = await sql`
      INSERT INTO monetization_orders
        (customer_id, order_type, title, amount_minor, currency, status, target_app_id)
      VALUES (${user.id}, ${type}, ${product.title}, ${price}::bigint, 'AFN', 'awaiting_payment',
        ${type === "featured_app" ? appId : null}::uuid)
      RETURNING id, order_type, title, amount_minor::text, currency, status, created_at
    `;
    return json(res, 201, { ok: true, order: rows[0], message: "سفارش ساخته شد. اکنون شماره پیگیری پرداخت را پس از پرداخت وارد کنید." });
  } catch {
    return json(res, 500, { error: "ساخت سفارش انجام نشد." });
  }
}
