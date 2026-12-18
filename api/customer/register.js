import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { json, method, sameOrigin } from "../_lib/http.js";
import { setCustomerCookie } from "../_lib/customer.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;
  if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const secret = process.env.AUTH_SECRET || "";
  if (!databaseUrl || secret.length < 32) return json(res, 503, { error: "تنظیمات سرور هنوز کامل نیست." });

  const name = String(req.body?.name || "").trim();
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  if (name.length < 2 || name.length > 80) return json(res, 400, { error: "نام باید بین ۲ تا ۸۰ حرف باشد." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json(res, 400, { error: "ایمیل معتبر وارد کنید." });
  if (password.length < 8 || password.length > 200) return json(res, 400, { error: "رمز عبور باید حداقل ۸ حرف داشته باشد." });

  try {
    const sql = neon(databaseUrl);
    const hash = await bcrypt.hash(password, 12);
    const rows = await sql`INSERT INTO users (display_name, email, password_hash, role, status)
      VALUES (${name}, ${email}, ${hash}, 'user', 'active')
      RETURNING id, display_name, email`;
    const user = rows[0];
    const token = await new SignJWT({ role: "user", email: user.email, name: user.display_name })
      .setProtectedHeader({ alg: "HS256" }).setSubject(user.id).setIssuedAt()
      .setExpirationTime("7d").setIssuer("afghan-market").setAudience("afghan-market-customer")
      .sign(new TextEncoder().encode(secret));
    setCustomerCookie(res, token);
    return json(res, 201, { ok: true, user: { id: user.id, name: user.display_name, email: user.email } });
  } catch (error) {
    if (String(error?.code) === "23505") return json(res, 409, { error: "این ایمیل قبلاً ثبت شده است؛ وارد حساب شوید." });
    return json(res, 500, { error: "ثبت‌نام انجام نشد. دوباره تلاش کنید." });
  }
}
