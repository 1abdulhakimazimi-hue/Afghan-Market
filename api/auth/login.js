import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { json, method, sameOrigin } from "../../lib/server/http.js";
import { clientIp, consumeRateLimit } from "../../lib/server/rate-limit.js";
import { createAuthSession } from "../../lib/server/sessions.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !password || password.length > 200)
    return json(res, 400, { error: "ایمیل و رمز عبور معتبر وارد کنید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const secret = process.env.AUTH_SECRET || "";
  if (!databaseUrl || secret.length < 32) return json(res, 503, { error: "سرویس حساب کاربری هنوز در سرور تنظیم نشده است." });
  try {
    const sql = neon(databaseUrl);
    let ipLimit, emailLimit;
    try {
      ipLimit = await consumeRateLimit(sql, "user-login-ip", clientIp(req), 12, 900);
      emailLimit = await consumeRateLimit(sql, "user-login-email", email, 6, 900);
    } catch {
      return json(res, 503, { error: "سامانهٔ امنیتی ورود موقتاً در دسترس نیست؛ بعداً تلاش کنید." });
    }
    if (!ipLimit.allowed || !emailLimit.allowed) {
      return json(res, 429, { error: "تلاش‌های ورود بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید.", retry_after: Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds) });
    }
    const rows = await sql`SELECT id, display_name, email, password_hash, role, status FROM users WHERE lower(email) = ${email} AND role = 'user' LIMIT 1`;
    if (!rows.length || rows[0].status !== "active" || !(await bcrypt.compare(password, rows[0].password_hash)))
      return json(res, 401, { error: "ایمیل یا رمز عبور نادرست است." });
    const user = rows[0];
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const jti = await createAuthSession(sql, { userId: user.id, role: "user", email: user.email, expiresAt });
    const token = await new SignJWT({ sub: user.id, role: user.role, email: user.email, jti })
      .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("30d")
      .setIssuer("afghan-store").setAudience("afghan-store-user").sign(new TextEncoder().encode(secret));
    res.setHeader("Set-Cookie", `afghan_user=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`);
    return json(res, 200, { ok: true, user: { name: user.display_name, email: user.email }, message: "ورود موفق بود." });
  } catch {
    return json(res, 500, { error: "ورود انجام نشد؛ لطفاً دوباره تلاش کنید." });
  }
}
