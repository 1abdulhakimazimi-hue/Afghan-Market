import { neon } from "@neondatabase/serverless";
import { jwtVerify } from "jose";
import { json, method, cookie, sameOrigin } from "../../lib/server/http.js";
import { hasActiveAuthSession, revokeAuthSession } from "../../lib/server/sessions.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "DELETE"])) return;
  if (req.method === "DELETE") {
    if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
    const token = cookie(req, "afghan_user");
    const secret = process.env.AUTH_SECRET || "";
    const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    let revocationUnavailable = false;
    if (token && secret.length >= 32) {
      let payload = null;
      try {
        const verified = await jwtVerify(token, new TextEncoder().encode(secret), { issuer: "afghan-store", audience: "afghan-store-user" });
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
    res.setHeader("Set-Cookie", "afghan_user=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
    if (revocationUnavailable) return json(res, 503, { ok: false, error: "کوکی پاک شد، اما ثبت خروج در سرور تأیید نشد؛ اتصال پایگاه‌داده را بررسی کنید." });
    return json(res, 200, { ok: true });
  }
  const token = cookie(req, "afghan_user");
  const secret = process.env.AUTH_SECRET || "";
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!token || secret.length < 32 || !databaseUrl) return json(res, 200, { authenticated: false });
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { issuer: "afghan-store", audience: "afghan-store-user" });
    const sql = neon(databaseUrl);
    if (!await hasActiveAuthSession(sql, payload, "user")) return json(res, 200, { authenticated: false });
    const rows = await sql`SELECT id, display_name, email, role FROM users WHERE id = ${payload.sub} AND status = 'active' LIMIT 1`;
    if (!rows.length) return json(res, 200, { authenticated: false });
    return json(res, 200, { authenticated: true, user: { name: rows[0].display_name, email: rows[0].email, role: rows[0].role } });
  } catch {
    return json(res, 200, { authenticated: false });
  }
}
