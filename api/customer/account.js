import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireCustomer } from "../_lib/customer.js";

const categories = new Set(["شبکه اجتماعی", "ابزار", "بازی", "آموزشی", "سرگرمی", "سایر"]);

export default async function handler(req, res) {
  const action = String(req.query?.action || "").toLowerCase();
  if (action !== "apps" && action !== "wallet") return json(res, 404, { error: "مسیر درخواست پیدا نشد." });
  if (action === "apps" && !method(req, res, ["GET", "POST"])) return;
  if (action === "wallet" && !method(req, res, ["GET"])) return;

  const user = await requireCustomer(req);
  if (!user) return json(res, 401, { error: action === "wallet" ? "برای دیدن کیف پول وارد حساب کاربری شوید." : "برای ادامه وارد حساب کاربری شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  const sql = neon(databaseUrl);

  if (action === "wallet") {
    try {
      const rows = await sql`SELECT credit_balance::text AS balance,
        CASE WHEN account_tier='gold' AND gold_until > now() THEN 'gold' ELSE 'standard' END AS account_tier,
        gold_until
        FROM users WHERE id = ${user.id} AND status = 'active' LIMIT 1`;
      if (!rows.length) return json(res, 404, { error: "حساب کاربری پیدا نشد." });
      const transactions = await sql`SELECT amount::text AS amount, currency, transaction_type, payment_status, created_at
        FROM credit_transactions WHERE user_id = ${user.id}
        ORDER BY created_at DESC LIMIT 10`;
      return json(res, 200, {
        balance: rows[0].balance,
        tier: rows[0].account_tier,
        gold_until: rows[0].gold_until,
        currency: "AFN",
        transactions: transactions.filter(t => t.payment_status === "paid" || t.transaction_type === "bonus")
      });
    } catch {
      return json(res, 503, { error: "ساختار کیف پول در دیتابیس هنوز فعال نشده است." });
    }
  }

  if (req.method === "GET") {
    try {
      const rows = await sql`SELECT id, name, category, version, status, rejection_reason, created_at, reviewed_at
        FROM apps WHERE owner_id = ${user.id} ORDER BY created_at DESC LIMIT 50`;
      return json(res, 200, { apps: rows });
    } catch {
      return json(res, 500, { error: "خواندن برنامه‌های شما ناموفق بود." });
    }
  }

  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const name = String(req.body?.name || "").trim();
  const description = String(req.body?.description || "").trim();
  const category = String(req.body?.category || "").trim();
  const version = String(req.body?.version || "").trim();
  const packageName = String(req.body?.package_name || "").trim();
  const apkUrl = String(req.body?.apk_url || "").trim();
  const fileSize = Number(req.body?.file_size || 0);
  if (name.length < 2 || name.length > 120) return json(res, 400, { error: "نام برنامه باید بین ۲ تا ۱۲۰ حرف باشد." });
  if (description.length > 3000) return json(res, 400, { error: "توضیحات بیش از حد طولانی است." });
  if (!categories.has(category)) return json(res, 400, { error: "دسته‌بندی را انتخاب کنید." });
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/.test(version)) return json(res, 400, { error: "نسخه برنامه را درست وارد کنید؛ نمونه: 1.0.0" });
  if (packageName && !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(packageName)) return json(res, 400, { error: "شناسه بسته معتبر نیست." });
  let parsed;
  try { parsed = new URL(apkUrl); } catch { return json(res, 400, { error: "فایل APK را بارگذاری کنید." }); }
  if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".blob.vercel-storage.com")) {
    return json(res, 400, { error: "نشانی فایل بارگذاری‌شده معتبر نیست." });
  }
  if (!Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > 150 * 1024 * 1024) {
    return json(res, 400, { error: "حجم فایل باید حداکثر ۱۵۰ مگابایت باشد." });
  }
  try {
    const rows = await sql`INSERT INTO apps
      (owner_id, name, description, category, version, package_name, apk_object_key, file_size, status)
      VALUES (${user.id}, ${name}, ${description}, ${category}, ${version}, ${packageName || null}, ${apkUrl}, ${fileSize}, 'pending')
      RETURNING id, name, category, version, status, created_at`;
    return json(res, 201, { ok: true, app: rows[0], message: "برنامه ثبت شد و پس از بررسی مدیر منتشر می‌شود." });
  } catch {
    return json(res, 500, { error: "ثبت برنامه انجام نشد. دوباره تلاش کنید." });
  }
}
