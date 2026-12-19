import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireCustomer } from "../_lib/customer.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const user = await requireCustomer(req);
  if (!user) return json(res, 401, { error: "برای ثبت پرداخت وارد حساب کاربری شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  const orderId = String(req.body?.order_id || "");
  const reference = String(req.body?.payer_reference || "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
    return json(res, 400, { error: "شناسه سفارش معتبر نیست." });
  }
  if (reference.length < 4 || reference.length > 180) {
    return json(res, 400, { error: "شماره پیگیری یا شناسه پرداخت معتبر وارد کنید." });
  }
  try {
    const sql = neon(databaseUrl);
    const rows = await sql`
      INSERT INTO payment_records (order_id, provider, payer_reference, amount_minor, currency, status)
      SELECT o.id, 'manual_transfer', ${reference}, o.amount_minor, o.currency, 'pending'
      FROM monetization_orders o
      WHERE o.id=${orderId}::uuid AND o.customer_id=${user.id}
        AND o.status='awaiting_payment'
        AND NOT EXISTS (
          SELECT 1 FROM payment_records p WHERE p.order_id=o.id AND p.status IN ('pending','verified')
        )
      RETURNING id, order_id, status, created_at
    `;
    if (!rows.length) return json(res, 409, { error: "سفارش پیدا نشد، پرداخت قبلاً ثبت شده یا وضعیت سفارش قابل پرداخت نیست." });
    return json(res, 201, { ok: true, payment: rows[0], message: "شماره پیگیری ثبت شد و برای بررسی مدیر فرستاده شد. این ثبت به معنی تأیید دریافت پول نیست." });
  } catch {
    return json(res, 500, { error: "ثبت شماره پیگیری پرداخت انجام نشد." });
  }
}
