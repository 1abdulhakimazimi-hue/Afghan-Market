import { neon } from "@neondatabase/serverless";
import { json, method, sameOrigin } from "../_lib/http.js";
import { requireAdmin } from "../_lib/admin.js";

const CURRENCIES = ["AFN", "IRR", "TRY"];

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST"])) return;
  const admin = await requireAdmin(req);
  if (!admin) return json(res, 401, { error: "برای انجام این کار وارد حساب مدیر شوید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده وصل نیست." });
  const sql = neon(databaseUrl);

  if (req.method === "GET") {
    try {
      const balances = await sql`
        WITH currencies AS (
          SELECT currency FROM platform_revenue_ledger
          UNION SELECT currency FROM owner_payout_records
          UNION SELECT 'AFN'::varchar(8)
          UNION SELECT 'IRR'::varchar(8)
          UNION SELECT 'TRY'::varchar(8)
        )
        SELECT c.currency,
          COALESCE((SELECT SUM(platform_fee_minor) FROM platform_revenue_ledger l WHERE l.currency=c.currency AND l.entry_type='sale'),0)::text AS gross_minor,
          COALESCE((SELECT SUM(platform_fee_minor) FROM platform_revenue_ledger l WHERE l.currency=c.currency AND l.entry_type='refund'),0)::text AS refunds_minor,
          COALESCE((SELECT SUM(amount_minor) FROM owner_payout_records p WHERE p.currency=c.currency AND p.status IN ('pending','processing','paid')),0)::text AS reserved_minor
        FROM currencies c ORDER BY c.currency
      `;
      const normalized = balances.map(row => {
        const available = BigInt(row.gross_minor) - BigInt(row.refunds_minor) - BigInt(row.reserved_minor);
        return { currency: row.currency, gross_minor: row.gross_minor, refunds_minor: row.refunds_minor,
          reserved_minor: row.reserved_minor, available_minor: (available > 0n ? available : 0n).toString() };
      });
      const payouts = await sql`SELECT id, amount_minor::text, currency, destination_label, destination_reference_masked, status, external_reference, created_at, processed_at, admin_note FROM owner_payout_records ORDER BY created_at DESC LIMIT 50`;
      const recent = await sql`SELECT id, gross_amount_minor::text, platform_fee_minor::text, currency, entry_type, created_at, note FROM platform_revenue_ledger ORDER BY created_at DESC LIMIT 50`;
      return json(res, 200, { balances: normalized, payouts, ledger: recent });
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
  const masked = /^\d{16,19}$/.test(card) && (country !== "IR" || card.length === 16) && (country !== "TR" || card.length === 16) ? "****" + card.slice(-4) : "";
  if (!/^\d{1,15}$/.test(amount) || BigInt(amount) < 1n) return json(res, 400, { error: "مبلغ برداشت معتبر نیست." });
  if (!destination || !masked) return json(res, 400, { error: "کشور یا شماره کارت معتبر نیست. شماره کارت را بررسی کنید." });
  if (currency !== expectedCurrency[country] || !CURRENCIES.includes(currency)) return json(res, 400, { error: "واحد پول با کشور کارت مطابقت ندارد." });

  try {
    const rows = await sql`
      INSERT INTO owner_payout_records (amount_minor, currency, destination_label, destination_reference_masked, status, admin_note)
      SELECT ${amount}::bigint, ${currency}, ${destination}, ${masked}, 'pending', 'درخواست برداشت توسط مدیر ثبت شد؛ پرداخت دستی پس از بررسی.'
      WHERE ${amount}::bigint <= (
        COALESCE((SELECT SUM(platform_fee_minor) FROM platform_revenue_ledger WHERE currency=${currency} AND entry_type='sale'),0)
        - COALESCE((SELECT SUM(platform_fee_minor) FROM platform_revenue_ledger WHERE currency=${currency} AND entry_type='refund'),0)
        - COALESCE((SELECT SUM(amount_minor) FROM owner_payout_records WHERE currency=${currency} AND status IN ('pending','processing','paid')),0)
      )
      RETURNING id, amount_minor::text, currency, status, created_at
    `;
    if (!rows.length) return json(res, 409, { error: "موجودی قابل برداشت در همین واحد پول کافی نیست." });
    await sql`INSERT INTO audit_logs (actor_email, action, target_type, target_id, metadata)
      VALUES (${admin.email}, 'owner_payout_requested', 'payout', ${rows[0].id}, ${JSON.stringify({ amount_minor: amount, currency })}::jsonb)`;
    return json(res, 201, { ok: true, payout: rows[0], message: "درخواست برداشت ثبت شد؛ این ثبت به معنی انتقال پول نیست و پرداخت باید جداگانه انجام شود." });
  } catch {
    return json(res, 500, { error: "ثبت درخواست برداشت انجام نشد." });
  }
}
