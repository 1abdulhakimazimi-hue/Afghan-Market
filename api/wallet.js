import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { cookie, json, method } from "../lib/server/http.js";
import { hasActiveAuthSession } from "../lib/server/sessions.js";
import { consumeRateLimit, clientIp } from "../lib/server/rate-limit.js";

export default async function handler(req,res) {
  if (!method(req,res,["GET"])) return;
  const secret=process.env.AUTH_SECRET||"", db=process.env.DATABASE_URL||process.env.POSTGRES_URL;
  const token=cookie(req,"afghan_user");
  if(secret.length<32||!db||!token) return json(res,401,{error:"برای مشاهدهٔ کیف پول وارد حساب کاربری شوید."});
  const sql=neon(db);
  let payload;
  try {
    ({payload}=await jwtVerify(token,new TextEncoder().encode(secret),{issuer:"afghan-store",audience:"afghan-store-user"}));
    if(payload.role!=="user"||!await hasActiveAuthSession(sql,payload,"user")) return json(res,401,{error:"نشست کاربری معتبر نیست."});
  } catch { return json(res,401,{error:"نشست کاربری معتبر نیست."}); }
  let limit;
  try { limit=await consumeRateLimit(sql,"wallet-user",String(payload.sub||clientIp(req)),60,60); }
  catch { return json(res,503,{error:"سامانهٔ امنیتی کیف پول در دسترس نیست."}); }
  if(!limit.allowed) return json(res,429,{error:"درخواست‌های کیف پول بیش از حد مجاز است.",retry_after:limit.retryAfterSeconds});

  try {
    const [balance,entries,estimates,controls]=await Promise.all([
      sql`SELECT COALESCE(sum(CASE WHEN entry_type='credit' THEN amount_minor ELSE -amount_minor END),0)::text AS confirmed_minor,
        count(*)::int AS ledger_entries
        FROM wallet_ledger WHERE wallet_type='user' AND user_id=${payload.sub} AND currency='AFN'`,
      sql`SELECT l.id,l.amount_minor::text,l.entry_type,l.currency,l.created_at,t.source_key,t.description,t.status,t.external_reference
        FROM wallet_ledger l JOIN monetization_transactions t ON t.id=l.transaction_id
        WHERE l.wallet_type='user' AND l.user_id=${payload.sub}
        ORDER BY l.created_at DESC LIMIT 50`,
      sql`SELECT currency,estimate_status,COALESCE(sum(amount_minor),0)::text AS amount_minor,count(*)::int AS entries
        FROM monetization_estimates WHERE user_id=${payload.sub}
        GROUP BY currency,estimate_status ORDER BY currency,estimate_status`,
      sql`SELECT payouts_enabled,transfers_enabled,withdrawable_enabled,bank_account_configured
        FROM monetization_runtime_settings WHERE id=1`
    ]);
    const confirmed=String(balance[0]?.confirmed_minor||"0");
    const count=Number(balance[0]?.ledger_entries||0);
    const control=controls[0]||{};
    const withdrawalsEnabled=Boolean(control.payouts_enabled&&control.withdrawable_enabled&&control.bank_account_configured);
    return json(res,200,{
      wallet:{
        currency:"AFN",
        confirmed_minor:confirmed,
        ledger_entries:count,
        has_confirmed_activity:count>0,
        withdrawable_minor:withdrawalsEnabled?confirmed:"0",
        withdrawals_enabled:withdrawalsEnabled,
        transfers_enabled:Boolean(control.transfers_enabled)
      },
      estimates,
      entries,
      message:"درآمد تخمینی و تأییدنشده جداست و به موجودی تأییدشده یا قابل برداشت اضافه نمی‌شود. برداشت و انتقال فعلاً غیرفعال است."
    });
  } catch { return json(res,500,{error:"خواندن کیف پول ناموفق بود."}); }
}
