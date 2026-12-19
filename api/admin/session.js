import { jwtVerify } from "jose";
import { cookie, json, method, sameOrigin } from "../_lib/http.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST"])) return;
  if (req.method === "POST") {
    if (!sameOrigin(req)) return json(res, 403, { error: "درخواست از مبدأ مجاز نیست." });
    res.setHeader("Set-Cookie", "afghan_admin=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
    return json(res, 200, { ok: true });
  }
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
