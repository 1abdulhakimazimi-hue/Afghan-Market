import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { json, method, sameOrigin, cookie } from "../_lib/http.js";

export default async function handler(req, res) {
  const action = String(req.query?.action || "").toLowerCase();

  if (action === "login") {
    if (!method(req, res, ["POST"])) return;
    if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const passwordHash = process.env.ADMIN_PASSWORD_HASH || "";
    const secret = process.env.AUTH_SECRET || "";
    if (!adminEmail || !passwordHash || !secret || secret.length < 32) {
      return json(res, 503, { error: "تنظیمات امن مدیر در سرور تکمیل نشده است." });
    }
    if (!email || !password || email.length > 254 || password.length > 200) {
      return json(res, 400, { error: "ایمیل و رمز عبور را درست وارد کنید." });
    }
    const emailOk = email === adminEmail;
    let passwordOk = false;
    try { passwordOk = await bcrypt.compare(password, passwordHash); } catch {}
    if (!emailOk || !passwordOk) return json(res, 401, { error: "ایمیل یا رمز عبور نادرست است." });
    const token = await new SignJWT({ role: "admin", email: adminEmail })
      .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("8h")
      .setIssuer("afghan-store").setAudience("afghan-store-admin")
      .sign(new TextEncoder().encode(secret));
    res.setHeader("Set-Cookie", `afghan_admin=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800`);
    return json(res, 200, { ok: true, email: adminEmail, message: "ورود مدیر موفق بود." });
  }

  if (action === "logout") {
    if (!method(req, res, ["POST"])) return;
    if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
    res.setHeader("Set-Cookie", "afghan_admin=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
    return json(res, 200, { ok: true });
  }

  if (action === "session") {
    if (!method(req, res, ["GET"])) return;
    const secret = process.env.AUTH_SECRET || "";
    const token = cookie(req, "afghan_admin");
    if (!secret || secret.length < 32 || !token) return json(res, 401, { authenticated: false });
    try {
      const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
        issuer: "afghan-store",
        audience: "afghan-store-admin"
      });
      if (payload.role !== "admin" || payload.email !== String(process.env.ADMIN_EMAIL || "").toLowerCase()) {
        return json(res, 401, { authenticated: false });
      }
      return json(res, 200, { authenticated: true, email: payload.email });
    } catch {
      return json(res, 401, { authenticated: false });
    }
  }

  return json(res, 404, { error: "مسیر درخواست پیدا نشد." });
}
