import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { json, method, sameOrigin, enforceRateLimit } from "../../lib/server/http.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length > 200)
    return json(res, 400, { error: "ایمیل و رمز عبور معتبر وارد کنید." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const secret = process.env.AUTH_SECRET || "";
  if (!databaseUrl || secret.length < 32) return json(res, 503, { error: "سرویس حساب کاربری هنوز در سرور تنظیم نشده است." });
  try {
    const sql = neon(databaseUrl);
    const rate = await enforceRateLimit(sql, req, "user-login", 12, 900);
    if (!rate.allowed) { res.setHeader("Retry-After", String(rate.retryAfter)); return json(res, 429, { error: "تلاش‌های ورود بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید." }); }
    const rows = await sql`SELECT id, display_name, email, password_hash, role, status FROM users WHERE lower(email) = ${email} LIMIT 1`;
    if (!rows.length || rows[0].status !== "active" || !(await bcrypt.compare(password, rows[0].password_hash)))
      return json(res, 401, { error: "ایمیل یا رمز عبور نادرست است." });
    const user = rows[0];
    const token = await new SignJWT({ sub: user.id, role: user.role, email: user.email })
      .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("365d")
      .setIssuer("afghan-store").setAudience("afghan-store-user").sign(new TextEncoder().encode(secret));
    res.setHeader("Set-Cookie", `afghan_user=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=31536000`);
    return json(res, 200, { ok: true, user: { name: user.display_name, email: user.email }, message: "ورود موفق بود." });
  } catch {
    return json(res, 500, { error: "ورود انجام نشد؛ لطفاً دوباره تلاش کنید." });
  }
}
