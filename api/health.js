import { json, method } from "./_lib/http.js";

export default function handler(req, res) {
  if (!method(req, res, ["GET"])) return;
  const databaseConfigured = Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  json(res, databaseConfigured ? 200 : 503, {
    service: "afghan-store-api",
    status: databaseConfigured ? "ready-for-database-check" : "setup-required",
    databaseConfigured,
    message: databaseConfigured ? "تنظیم دیتابیس موجود است؛ اتصال در درخواست‌های دیتابیس بررسی می‌شود." : "برای فعال‌شدن امکانات واقعی، دیتابیس باید تنظیم شود."
  });
}
