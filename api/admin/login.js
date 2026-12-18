import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { json, method, sameOrigin } from "../_lib/http.js";

export default async function handler(req, res) {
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
  if (!emailOk || !passwordOk) {
    return json(res, 401, { error: "ایمیل یا رمز عبور نادرست است." });
  }

  const key = new TextEncoder().encode(secret);
  const token = await new SignJWT({ role: "admin", email: adminEmail })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("8h")
    .setIssuer("afghan-store")
    .setAudience("afghan-store-admin")
    .sign(key);

  res.setHeader("Set-Cookie", `afghan_admin=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800`);
  return json(res, 200, { ok: true, email: adminEmail, message: "ورود مدیر موفق بود." });
}
