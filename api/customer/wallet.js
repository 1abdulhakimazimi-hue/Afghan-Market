import { neon } from "@neondatabase/serverless";
import { json, method } from "../_lib/http.js";
import { requireCustomer } from "../_lib/customer.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET"])) return;
  const user = await requireCustomer(req);
  if (!user) return json(res, 401, { error: "برای دیدن کیف پول وارد حساب کاربری شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  try {
    const sql = neon(databaseUrl);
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
