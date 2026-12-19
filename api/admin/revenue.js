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
      const [totals] = await sql`
        SELECT
          COALESCE((SELECT SUM(platform_fee_minor) FROM platform_revenue_ledger WHERE entry_type = 'sale'),0)::text AS gross_revenue,
          COALESCE((SELECT SUM(platform_fee_minor) FROM platform_revenue_ledger WHERE entry_type = 'refund'),0)::text AS refunds,
          COALESCE((SELECT SUM(amount_minor) FROM owner_payout_records WHERE status IN ('pending','processing','paid')),0)::text AS reserved_payouts
      `;
      const available = BigInt(totals.gross_revenue) - BigInt(totals.refunds) - BigInt(totals.reserved_payouts);
      const payouts = await sql`SELECT id, amount_minor::text, currency, destination_label, destination_reference_masked, status, external_reference, created_at, processed_at, admin_note
        FROM owner_payout_records ORDER BY created_at DESC LIMIT 50`;
      const recent = await sql`SELECT id, gross_amount_minor::text, platform_fee_minor::text, currency, entry_type, created_at, note
        FROM platform_revenue_ledger ORDER BY created_at DESC LIMIT 50`;
      return json(res, 200, {
        revenue_total_minor: totals.gross_revenue,
        refunds_minor: totals.refunds,
        reserved_payouts_minor: totals.reserved_payouts,
        available_minor: (available > 0n ? available : 0n).toString(),
        payouts, ledger: recent
      });
    } catch {
      return json(res, 503, { error: "جدول‌های درآمد هنوز در دیتابیس ساخته نشده‌اند؛ ابتدا migration درآمدزایی را اجرا کنید." });
    }
  }

  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const amount = String(req.body?.amount_minor || "");
  const country = String(req.body?.country || "").toUpperCase();
  const card = String(req.body?.card_number || "").replace(/\D/g, "");
  const countryNames = { AF: "افغانستان", IR: "ایران", TR: "ترکیه" };
  const expectedCurrency = { AF: "AFN", IR: "IRR", TR: "TRY" };
  const currency = String(req.body?.currency || "").toUpperCase();
  const destination = countryNames[country] ? countryNames[country] + " - کارت بانکی" : "";
  const reference = /^\d{16,19}$/.test(card) && (country !== "IR" || card.length === 16) && (country !== "TR" || card.length === 16) ? "****" + card.slice(-4) : "";
  if (!/^\d{1,15}$/.test(amount) || BigInt(amount) < 1n) return json(res, 400, { error: "مبلغ برداشت معتبر نیست." });
  if (!destination || !reference) return json(res, 400, { error: "کشور یا شماره کارت معتبر نیست. شماره کارت را بررسی کنید." });
  if (currency !== expectedCurrency[country]) return json(res, 400, { error: "واحد پول با کشور کارت مطابقت ندارد." });
  try {
    const rows = await sql`
      INSERT INTO owner_payout_records (amount_minor, currency, destination_label, destination_reference_masked, status, admin_note)
      SELECT ${amount}::bigint, ${currency}, ${destination}, ${reference || null}, 'pending', 'درخواست برداشت توسط مدیر ثبت شد؛ پرداخت دستی پس از بررسی.'
      WHERE ${amount}::bigint <= (
        COALESCE((SELECT SUM(platform_fee_minor) FROM platform_revenue_ledger WHERE entry_type = 'sale'),0)
        - COALESCE((SELECT SUM(platform_fee_minor) FROM platform_revenue_ledger WHERE entry_type = 'refund'),0)
        - COALESCE((SELECT SUM(amount_minor) FROM owner_payout_records WHERE status IN ('pending','processing','paid')),0)
      )
      RETURNING id, amount_minor::text, currency, status, created_at
    `;
    if (!rows.length) return json(res, 409, { error: "موجودی قابل برداشت کافی نیست یا مبلغ از موجودی بیشتر است." });
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'owner_payout_requested', 'payout', ${rows[0].id}, ${JSON.stringify({ amount_minor: amount, currency })}::jsonb)`;
    return json(res, 201, { ok: true, payout: rows[0], message: "درخواست برداشت ثبت شد؛ پس از پرداخت واقعی، مدیر باید وضعیت را به پرداخت‌شده تغییر دهد." });
  } catch {
    return json(res, 500, { error: "ثبت درخواست برداشت انجام نشد." });
  }
}
