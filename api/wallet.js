import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { cookie, json, method, sameOrigin } from "../lib/server/http.js";
import { hasActiveAuthSession } from "../lib/server/sessions.js";
import { consumeRateLimit, clientIp } from "../lib/server/rate-limit.js";

export default async function handler(req,res) {
  if (!method(req,res,["GET","POST"])) return;
  const secret=process.env.AUTH_SECRET||"", db=process.env.DATABASE_URL||process.env.POSTGRES_URL;
  const token=cookie(req,"afghan_user");
  if(secret.length<32||!db||!token) return json(res,401,{error:"برای مشاهدهٔ کیف پول وارد حساب کاربری شوید."});
  const sql=neon(db);
  let payload;
  try {
    ({payload}=await jwtVerify(token,new TextEncoder().encode(secret),{issuer:"afghan-store",audience:"afghan-store-user"}));
    if(payload.role!=="user"||!await hasActiveAuthSession(sql,payload,"user")) return json(res,401,{error:"نشست کاربری معتبر نیست."});
  } catch { return json(res,401,{error:"نشست کاربری معتبر نیست."}); }
  if(req.method==="POST"&&!sameOrigin(req)) return json(res,403,{error:"درخواست از مبدأ مجاز نیست."});
  let limit;
  try { limit=await consumeRateLimit(sql,"wallet-user",String(payload.sub||clientIp(req)),req.method==="GET"?60:4,60); }
  catch { return json(res,503,{error:"سامانهٔ امنیتی کیف پول در دسترس نیست."}); }
  if(!limit.allowed) return json(res,429,{error:"درخواست‌های کیف پول بیش از حد مجاز است.",retry_after:limit.retryAfterSeconds});

  if(req.method==="GET") {
    try {
      const [balance,entries,payouts]=await Promise.all([
        sql`SELECT COALESCE(sum(CASE WHEN entry_type='credit' THEN amount_minor ELSE -amount_minor END),0)::bigint AS earned_minor FROM wallet_ledger WHERE wallet_type='user' AND user_id=${payload.sub} AND currency='AFN'`,
        sql`SELECT l.id,l.amount_minor,l.entry_type,l.currency,l.created_at,t.source_key,t.description,t.status FROM wallet_ledger l JOIN monetization_transactions t ON t.id=l.transaction_id WHERE l.wallet_type='user' AND l.user_id=${payload.sub} ORDER BY l.created_at DESC LIMIT 50`,
        sql`SELECT id,amount_minor,currency,destination_type,destination_hint,status,admin_note,created_at,reviewed_at FROM payout_requests WHERE user_id=${payload.sub} ORDER BY created_at DESC LIMIT 30`
      ]);
      const reserved=await sql`SELECT COALESCE(sum(amount_minor),0)::bigint AS reserved_minor FROM payout_requests WHERE user_id=${payload.sub} AND currency='AFN' AND status IN ('pending','approved')`;
      const earned=Number(balance[0]?.earned_minor||0),held=Number(reserved[0]?.reserved_minor||0);
      return json(res,200,{currency:"AFN",earned_minor:earned,reserved_minor:held,available_minor:Math.max(0,earned-held),entries,payouts,withdrawals_enabled:false});
    } catch { return json(res,500,{error:"خواندن کیف پول ناموفق بود."}); }
  }

  const amount=Number(req.body?.amount_minor),key=String(req.body?.idempotency_key||""),destinationType=String(req.body?.destination_type||"manual_contact"),hint=String(req.body?.destination_hint||"").trim();
  if(!Number.isSafeInteger(amount)||amount<100||amount>1000000000000||!/^[-A-Za-z0-9_:/.]{8,180}$/.test(key)||!["manual_contact","bank_future"].includes(destinationType)||hint.length<3||hint.length>120)
    return json(res,400,{error:"مبلغ یا مشخصات درخواست برداشت معتبر نیست. شماره کارت و رمز بانکی را اینجا وارد نکنید."});
  try {
    const inserted=await sql`WITH earned AS (
      SELECT COALESCE(sum(CASE WHEN entry_type='credit' THEN amount_minor ELSE -amount_minor END),0)::bigint AS value
      FROM wallet_ledger WHERE wallet_type='user' AND user_id=${payload.sub} AND currency='AFN'
    ), reserved AS (
      SELECT COALESCE(sum(amount_minor),0)::bigint AS value FROM payout_requests
      WHERE user_id=${payload.sub} AND currency='AFN' AND status IN ('pending','approved')
    )
    INSERT INTO payout_requests(user_id,amount_minor,currency,destination_type,destination_hint,idempotency_key)
    SELECT ${payload.sub},${amount},'AFN',${destinationType},${hint},${key}
    FROM earned,reserved WHERE earned.value-reserved.value>=${amount}
    ON CONFLICT(idempotency_key) DO NOTHING
    RETURNING id,amount_minor,currency,status,created_at`;
    if(!inserted.length) {
      const existing=await sql`SELECT id,user_id,amount_minor,currency,destination_type,destination_hint,status,created_at FROM payout_requests WHERE idempotency_key=${key} LIMIT 1`;
      if(existing.length&&existing[0].user_id===payload.sub&&Number(existing[0].amount_minor)===amount&&existing[0].destination_type===destinationType&&existing[0].destination_hint===hint) return json(res,200,{ok:true,idempotent:true,payout:existing[0]});
      return json(res,409,{error:"موجودی قابل برداشت کافی نیست یا کلید درخواست تکراری است."});
    }
    await sql`INSERT INTO audit_logs(actor_email,action,target_type,target_id,metadata) VALUES(${payload.email},'wallet_payout_requested','payout_request',${inserted[0].id},${JSON.stringify({amount_minor:amount,currency:"AFN"})}::jsonb)`;
    return json(res,201,{ok:true,payout:inserted[0],message:"درخواست برداشت ثبت شد؛ هیچ انتقال بانکی انجام نشده است."});
  } catch { return json(res,500,{error:"ثبت درخواست برداشت ناموفق بود."}); }
}
