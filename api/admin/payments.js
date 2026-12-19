import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireAdmin } from "../_lib/admin.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST"])) return;
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "برای انجام این کار وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  const sql = neon(databaseUrl);

  if (req.method === "GET") {
    try {
      const payments = await sql`
        SELECT p.id, p.order_id, p.provider, p.payer_reference, p.amount_minor::text,
          p.currency, p.status, p.proof_url, p.created_at,
          o.order_type, o.title, o.amount_minor::text AS order_amount_minor,
          o.currency AS order_currency, o.status AS order_status
        FROM payment_records p
        JOIN monetization_orders o ON o.id = p.order_id
        WHERE p.status = 'pending' AND o.status IN ('pending','awaiting_payment')
        ORDER BY p.created_at ASC LIMIT 100
      `;
      return json(res, 200, { payments });
    } catch {
      return json(res, 503, { error: "جدول‌های پرداخت آماده نیستند؛ migration درآمدزایی را اجرا کنید." });
    }
  }

  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const paymentId = String(req.body?.payment_id || "");
  const action = String(req.body?.action || "");
  if (!/^[0-9a-f-]{36}$/i.test(paymentId) || !["verify", "reject"].includes(action)) {
    return json(res, 400, { error: "درخواست پرداخت معتبر نیست." });
  }

  try {
    if (action === "reject") {
      const rows = await sql`
        UPDATE payment_records SET status='failed', verified_by=${admin.email}, verified_at=now()
        WHERE id=${paymentId}::uuid AND status='pending'
        RETURNING id
      `;
      if (!rows.length) return json(res, 409, { error: "این پرداخت قبلاً بررسی شده یا وجود ندارد." });
      await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
        VALUES (${admin.email}, 'payment_rejected', 'payment', ${paymentId}, '{}'::jsonb)`;
      return json(res, 200, { ok: true, message: "پرداخت رد شد." });
    }

    const rows = await sql`
      WITH candidate AS (
        SELECT p.id, p.order_id, p.amount_minor, p.currency
        FROM payment_records p
        JOIN monetization_orders o ON o.id=p.order_id
        WHERE p.id=${paymentId}::uuid AND p.status='pending'
          AND o.status IN ('pending','awaiting_payment')
          AND p.amount_minor=o.amount_minor AND p.currency=o.currency
        FOR UPDATE OF p
      ),
      verified AS (
        UPDATE payment_records p
        SET status='verified', verified_by=${admin.email}, verified_at=now()
        FROM candidate c WHERE p.id=c.id
        RETURNING p.id, p.order_id, p.amount_minor, p.currency
      ),
      paid_order AS (
        UPDATE monetization_orders o
        SET status='paid', paid_at=now(), reviewed_by=${admin.email}, reviewed_at=now()
        FROM verified v WHERE o.id=v.order_id
        RETURNING o.id, o.customer_id, o.target_app_id, o.order_type, o.title, o.amount_minor, o.currency
      ),
      featured_activation AS (
        UPDATE apps a
        SET is_featured=true,
          featured_until=GREATEST(COALESCE(a.featured_until, now()), now()) + interval '30 days',
          promotion_note='جایگاه ویژه پس از تأیید پرداخت فعال شد.'
        FROM paid_order o
        WHERE o.order_type='featured_app' AND a.id=o.target_app_id
        RETURNING a.id
      ),
      gold_activation AS (
        UPDATE users u
        SET account_tier='gold', gold_since=COALESCE(u.gold_since, now()),
          gold_until=GREATEST(COALESCE(u.gold_until, now()), now()) + interval '1 year'
        FROM paid_order o
        WHERE o.order_type='gold_membership' AND u.id=o.customer_id
        RETURNING u.id
      ),
      ad_activation AS (
        UPDATE ad_campaigns a SET status='active'
        FROM paid_order o
        WHERE o.order_type='business_ad' AND a.order_id=o.id
        RETURNING a.id
      ),
      recorded AS (
        INSERT INTO platform_revenue_ledger
          (order_id, gross_amount_minor, platform_fee_minor, currency, entry_type, note)
        SELECT id, amount_minor, amount_minor, currency, 'sale',
          'پرداخت پس از بررسی دستی مدیر تأیید شد: ' || title
        FROM paid_order
        WHERE order_type IN ('featured_app','business_ad','gold_membership')
        ON CONFLICT (order_id) WHERE entry_type='sale' DO NOTHING
        RETURNING id
      )
      SELECT v.id, v.order_id, o.order_type,
        EXISTS(SELECT 1 FROM recorded) AS revenue_recorded
      FROM verified v JOIN paid_order o ON o.id=v.order_id
    `;
    if (!rows.length) return json(res, 409, { error: "پرداخت قابل تأیید نیست؛ مبلغ، واحد پول یا وضعیت سفارش را بررسی کنید." });
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'payment_verified', 'payment', ${paymentId},
        ${JSON.stringify({ order_type: rows[0].order_type, revenue_recorded: rows[0].revenue_recorded })}::jsonb)`;
    return json(res, 200, {
      ok: true,
      revenue_recorded: rows[0].revenue_recorded,
      message: rows[0].revenue_recorded
        ? "پرداخت تأیید شد و درآمد در موجودی افغان مارکت ثبت گردید."
        : "پرداخت تأیید شد؛ این شارژ اعتبار مشتری است و تا زمان مصرف، درآمد قابل برداشت محسوب نمی‌شود."
    });
  } catch {
    return json(res, 500, { error: "بررسی پرداخت انجام نشد." });
  }
}
