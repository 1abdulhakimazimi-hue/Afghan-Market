import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookie, json, method, sameOrigin } from "../../lib/server/http.js";
import { neon } from "@neondatabase/serverless";
import { clientIp, consumeRateLimit } from "../../lib/server/rate-limit.js";
import { createAuthSession, hasActiveAuthSession, revokeAuthSession } from "../../lib/server/sessions.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST"])) return;
  const secret = process.env.AUTH_SECRET || "";
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;

  if (req.method === "POST") {
    if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
    if (req.body?.action === "login") {
      const email = String(req.body?.email || "").trim().toLowerCase();
      const password = String(req.body?.password || "");
      const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
      const passwordHash = process.env.ADMIN_PASSWORD_HASH || "";
      if (!adminEmail || !passwordHash || secret.length < 32)
        return json(res, 503, { error: "تنظیمات امن مدیر در سرور تکمیل نشده است." });
      if (!email || !password || email.length > 254 || password.length < 8 || password.length > 200)
        return json(res, 400, { error: "ایمیل و رمز عبور را درست وارد کنید." });
      if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده برای کنترل امن ورود مدیر تنظیم نشده است." });
      const sql = neon(databaseUrl);
      let ipLimit, adminLimit;
      try {
        ipLimit = await consumeRateLimit(sql, "admin-login-ip", clientIp(req), 6, 900);
        adminLimit = await consumeRateLimit(sql, "admin-login-account", adminEmail, 5, 900);
      } catch {
        return json(res, 503, { error: "سامانهٔ امنیتی ورود مدیر موقتاً در دسترس نیست؛ بعداً تلاش کنید." });
      }
      if (!ipLimit.allowed || !adminLimit.allowed) {
        return json(res, 429, { error: "تلاش‌های ورود مدیر بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید.", retry_after: Math.max(ipLimit.retryAfterSeconds, adminLimit.retryAfterSeconds) });
      }
      let passwordOk = false;
      try { passwordOk = await bcrypt.compare(password, passwordHash); } catch {}
      if (email !== adminEmail || !passwordOk)
        return json(res, 401, { error: "ایمیل یا رمز عبور نادرست است." });
      const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
      const jti = await createAuthSession(sql, { role: "admin", email: adminEmail, expiresAt });
      const token = await new SignJWT({ role: "admin", email: adminEmail, jti })
        .setProtectedHeader({ alg: "HS256" }).setIssuedAt()
        .setExpirationTime("8h").setIssuer("afghan-store")
        .setAudience("afghan-store-admin").sign(new TextEncoder().encode(secret));
      res.setHeader("Set-Cookie", `afghan_admin=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800`);
      return json(res, 200, { ok: true, email: adminEmail, message: "ورود مدیر موفق بود." });
    }
    if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده برای ثبت خروج مدیر تنظیم نشده است." });
    let logoutLimit;
    try { logoutLimit = await consumeRateLimit(neon(databaseUrl), "admin-logout-ip", clientIp(req), 30, 60); }
    catch { return json(res, 503, { error: "سامانهٔ امنیتی خروج مدیر موقتاً در دسترس نیست." }); }
    if (!logoutLimit.allowed) return json(res, 429, { error: "درخواست‌های خروج مدیر بیش از حد مجاز است.", retry_after: logoutLimit.retryAfterSeconds });
    const token = cookie(req, "afghan_admin");
    let revocationUnavailable = false;
    if (token && secret.length >= 32) {
      let payload = null;
      try {
        const verified = await jwtVerify(token, new TextEncoder().encode(secret), { issuer: "afghan-store", audience: "afghan-store-admin" });
        payload = verified.payload;
      } catch {
        // Invalid or expired tokens have no active session to revoke.
      }
      if (payload) {
        if (!databaseUrl) revocationUnavailable = true;
        else {
          try { await revokeAuthSession(neon(databaseUrl), payload); }
          catch { revocationUnavailable = true; }
        }
      }
    }
    res.setHeader("Set-Cookie", "afghan_admin=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
    if (revocationUnavailable) return json(res, 503, { ok: false, error: "کوکی پاک شد، اما ثبت خروج مدیر در سرور تأیید نشد." });
    return json(res, 200, { ok: true });
  }

  if (!databaseUrl) return json(res, 503, { error: "پایگاه‌داده برای بررسی نشست مدیر تنظیم نشده است." });
  let sessionLimit;
  try { sessionLimit = await consumeRateLimit(neon(databaseUrl), "admin-session-check-ip", clientIp(req), 60, 60); }
  catch { return json(res, 503, { error: "سامانهٔ امنیتی نشست مدیر موقتاً در دسترس نیست." }); }
  if (!sessionLimit.allowed) return json(res, 429, { error: "درخواست‌های بررسی نشست مدیر بیش از حد مجاز است.", retry_after: sessionLimit.retryAfterSeconds });
  const token = cookie(req, "afghan_admin");
  if (secret.length < 32 || !token) return json(res, 401, { authenticated: false });
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: "afghan-store", audience: "afghan-store-admin"
    });
    if (payload.role !== "admin" || payload.email !== String(process.env.ADMIN_EMAIL || "").trim().toLowerCase())
      return json(res, 401, { authenticated: false });
    if (!databaseUrl || !await hasActiveAuthSession(neon(databaseUrl), payload, "admin"))
      return json(res, 401, { authenticated: false });
    return json(res, 200, { authenticated: true, email: payload.email });
  } catch {
    return json(res, 401, { authenticated: false });
  }
}
