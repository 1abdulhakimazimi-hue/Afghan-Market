import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { json, method, sameOrigin } from "../_lib/http.js";
import { setCustomerCookie, requireCustomer } from "../_lib/customer.js";

export default async function handler(req, res) {
  const action = String(req.query?.action || "").toLowerCase();

  if (action === "login") {
    if (!method(req, res, ["POST"])) return;
    if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
    const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    const secret = process.env.AUTH_SECRET || "";
    if (!databaseUrl || secret.length < 32) return json(res, 503, { error: "تنظیمات سرور هنوز کامل نیست." });
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!email || !password) return json(res, 400, { error: "ایمیل و رمز عبور را وارد کنید." });
    try {
      const sql = neon(databaseUrl);
      const rows = await sql`SELECT id, display_name, surname, email, password_hash, status FROM users WHERE email = ${email} AND role = 'user' LIMIT 1`;
      const user = rows[0];
      const valid = user ? await bcrypt.compare(password, user.password_hash) : false;
      if (!valid || user.status !== "active") return json(res, 401, { error: "ایمیل یا رمز عبور درست نیست." });
      const token = await new SignJWT({ role: "user", email: user.email, name: [user.display_name, user.surname].filter(Boolean).join(" ") })
        .setProtectedHeader({ alg: "HS256" }).setSubject(user.id).setIssuedAt()
        .setExpirationTime("7d").setIssuer("afghan-market").setAudience("afghan-market-customer")
        .sign(new TextEncoder().encode(secret));
      setCustomerCookie(res, token);
      return json(res, 200, { ok: true, user: { id: user.id, name: [user.display_name, user.surname].filter(Boolean).join(" "), email: user.email } });
    } catch {
      return json(res, 500, { error: "ورود انجام نشد. دوباره تلاش کنید." });
    }
  }

  if (action === "logout") {
    if (!method(req, res, ["POST"])) return;
    if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
    res.setHeader("Set-Cookie", "afghan_customer=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
    return json(res, 200, { ok: true });
  }

  if (action === "session") {
    if (!method(req, res, ["GET"])) return;
    const user = await requireCustomer(req);
    if (!user) return json(res, 401, { authenticated: false });
    return json(res, 200, { authenticated: true, user: { id: user.id, name: user.name, email: user.email } });
  }

  return json(res, 404, { error: "مسیر درخواست پیدا نشد." });
}
