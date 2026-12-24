import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { json, method, sameOrigin } from "../../lib/server/http.js";
import { clientIp, consumeRateLimit } from "../../lib/server/rate-limit.js";
import { createAuthSession } from "../../lib/server/sessions.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const name = String(req.body?.name || "").trim();
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  if (name.length < 2 || name.length > 80) return json(res, 400, { error: "نام باید بین ۲ تا ۸۰ حرف باشد." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json(res, 400, { error: "ایمیل معتبر وارد کنید." });
  if (password.length < 8 || password.length > 200) return json(res, 400, { error: "رمز عبور باید حداقل ۸ حرف باشد." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const secret = process.env.AUTH_SECRET || "";
  if (!databaseUrl || secret.length < 32) return json(res, 503, { error: "سرویس حساب کاربری هنوز در سرور تنظیم نشده است." });
  try {
    const sql = neon(databaseUrl);
    let limit;
    try { limit = await consumeRateLimit(sql, "user-register-ip", clientIp(req), 6, 3600); }
    catch { return json(res, 503, { error: "سامانهٔ امنیتی ثبت‌نام موقتاً در دسترس نیست؛ بعداً تلاش کنید." }); }
    if (!limit.allowed) return json(res, 429, { error: "ثبت‌نام‌های پیاپی بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید.", retry_after: limit.retryAfterSeconds });
    const existing = await sql`SELECT id FROM users WHERE lower(email) = ${email} LIMIT 1`;
    if (existing.length) return json(res, 409, { error: "این ایمیل قبلاً ثبت‌نام شده است. وارد حساب خود شوید." });
    const passwordHash = await bcrypt.hash(password, 12);
    const rows = await sql`INSERT INTO users (display_name, email, password_hash) VALUES (${name}, ${email}, ${passwordHash}) ON CONFLICT DO NOTHING RETURNING id, display_name, email, role`;
    if (!rows.length) return json(res, 409, { error: "این ایمیل قبلاً ثبت‌نام شده است. وارد حساب خود شوید." });
    const user = rows[0];
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const jti = await createAuthSession(sql, { userId: user.id, role: "user", email: user.email, expiresAt });
    const token = await new SignJWT({ sub: user.id, role: user.role, email: user.email, jti })
      .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("30d")
      .setIssuer("afghan-store").setAudience("afghan-store-user").sign(new TextEncoder().encode(secret));
    res.setHeader("Set-Cookie", `afghan_user=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`);
    return json(res, 201, { ok: true, user: { name: user.display_name, email: user.email }, message: "ثبت‌نام موفق بود." });
  } catch (error) {
    if (error?.code === "23505") return json(res, 409, { error: "این ایمیل قبلاً ثبت‌نام شده است. وارد حساب خود شوید." });
    return json(res, 500, { error: "ثبت‌نام انجام نشد؛ لطفاً دوباره تلاش کنید." });
  }
}
